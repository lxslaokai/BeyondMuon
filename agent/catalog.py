"""Topic searches. Only public keywords go to fixed, credential-free adapters."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from http.client import HTTPException
import json
import re
import time
from urllib.parse import quote, urlencode
from xml.etree import ElementTree as ET

from . import adapters, patents, reading, relevance, research, sources

SIZE = 15
PAPERS = ('crossref', 'arxiv', 'openalex', 'semantic', 'pmc')
PATENTS = ('epmc', 's2pat')


def public(value):
    value = ' '.join(reading.checked(value, 160).split())
    if len(value) < 2 or not re.search(r'\w', value) or '://' in value or '@' in value:
        raise reading.Problem('请输入公开题名或检索词，不要输入链接、邮箱或密钥。')
    return value


def translate(text):
    for name, term in sorted(research.VOCAB.items(), key=lambda pair: -len(pair[0])):
        text = text.replace(name, ' '+term+' ')
    return ' '.join(text.split())


def words(text):
    return list(dict.fromkeys(t for t in re.findall(r'[\w]+',text.casefold())
                              if len(t)>1 and t not in research.STOP))[:16]


def endpoint(source, q, page, recent):
    start = (page-1)*SIZE
    if source == 'arxiv':
        terms = words(q)[:7]
        if not terms:
            terms = [re.sub(r'[^\w ]',' ',q)]
        return 'https://export.arxiv.org/api/query?'+urlencode(dict(
            search_query=' AND '.join('all:"'+t+'"' for t in terms), start=start, max_results=SIZE,
            sortBy='lastUpdatedDate' if recent else 'relevance', sortOrder='descending'))
    if source == 'crossref':
        return 'https://api.crossref.org/works?'+urlencode({'query.bibliographic':q, 'offset':start,
            'rows':SIZE, 'select':'title,DOI,published,abstract,reference',
            'sort':'published' if recent else 'relevance','order':'desc'})
    if source == 'openalex':
        args = dict(search=q, page=page, per_page=SIZE,
                    select='id,doi,title,publication_date,abstract_inverted_index,referenced_works')
        if recent:
            args['sort']='publication_date:desc'
        return 'https://api.openalex.org/works?'+urlencode(args)
    if source == 'semantic':
        return 'https://api.semanticscholar.org/graph/v1/paper/search?'+urlencode(dict(
            query=q, offset=start, limit=SIZE, fields='title,abstract,externalIds,year,publicationDate'))
    if source == 'pmc':
        query = '('+' AND '.join(words(q) or [q])+') AND (SRC:MED OR SRC:PMC OR SRC:PPR)'
        if recent:
            query += ' sort_date:y'
        return reading.PMC+'search?'+urlencode(dict(query=query, format='json', resultType='core',
                                                  pageSize=SIZE))
    if source == 's2pat':
        return patents.url(q, start, SIZE)
    if source == 'epmc':
        return adapters.adapter(source).url('SRC:PAT AND ('+' AND '.join(words(q) or [q])+')')
    raise ValueError('unknown source')


def doi(value):
    text = re.sub(r'^https?://(?:dx\.)?doi\.org/', '', str(value).strip().lower())
    return text if re.fullmatch(r'10\.\d{4,9}/[^\s\x00-\x1f<>"#?]{1,220}',text) else ''


def abstract(index):
    if not index:
        return ''
    ordered = [(n,t) for t,positions in index.items() for n in positions if type(n) is int and 0<=n<1200]
    return ' '.join(t for n,t in sorted(ordered))


def records(name, raw):
    if name in PATENTS or name=='arxiv':
        for key,url,title,summary,published,updated,v in adapters.adapter(name).parse(raw):
            yield dict(title=title, abstract=summary, published=published, updated=updated, version=v,
                       url=url, original=key, aliases=[key])
        return
    data = json.loads(raw)
    if name=='crossref':
        for row in data['message']['items']:
            date = row.get('published',{}).get('date-parts',[[]])[0]
            yield dict(title=(row.get('title') or [''])[0], published='-'.join(str(n).zfill(2) for n in date),
                       abstract=row.get('abstract'), doi=doi(row.get('DOI')),
                       references=['doi:'+d for ref in row.get('reference',[]) if (d:=doi(ref.get('DOI')))])
    elif name=='semantic':
        for row in data['data']:
            ids = row.get('externalIds') or {}
            arx = str(ids.get('ArXiv',''))
            pid = row.get('paperId','')
            if re.fullmatch('[a-fA-F0-9]{40}',pid):
                yield dict(title=row.get('title'), abstract=row.get('abstract'), doi=doi(ids.get('DOI')),
                           published=row.get('publicationDate') or row.get('year'),
                           aliases=['s2:'+pid]+(['arxiv:'+arx] if re.fullmatch(r'\d{4}\.\d{4,5}',arx) else []),
                           url='https://www.semanticscholar.org/paper/'+pid)
    elif name=='openalex':
        for row in data['results']:
            url = row['id']
            if re.fullmatch(r'https://openalex\.org/W\d+',url):
                yield dict(title=row.get('title'), abstract=abstract(row.get('abstract_inverted_index')),
                           doi=doi(row.get('doi')), published=row.get('publication_date'), url=url, aliases=[url],
                           references=[r for r in row.get('referenced_works',[]) if re.fullmatch(r'https://openalex\.org/W\d+',r)])
    else:
        for row in data['resultList']['result']:
            src, pid = row.get('source'), row.get('id','')
            if src in ('MED','PMC','PPR') and re.fullmatch(r'[A-Za-z0-9]+',pid):
                yield dict(title=row.get('title'), abstract=row.get('abstractText'), doi=doi(row.get('doi')),
                           published=row.get('firstPublicationDate') or row.get('pubYear'),
                           aliases=[src+':'+pid],url='https://europepmc.org/article/'+src+'/'+pid)


def collect(source, q, page, recent, fetch, today, *, link=None):
    url = link[0] if link else endpoint(source,q,page,recent)
    trace = dict(source=source,query=q,url=url,page=page,count=0,error='',future=0)
    rows = []
    try:
        if source=='arxiv' and fetch is reading.fetch:
            with sources._arxiv_lock:
                time.sleep(max(0.,sources._arxiv_after-time.monotonic()))
                sources._arxiv_after = time.monotonic()+3.2
                raw = fetch(url)
        else:
            raw = fetch(url)
        if link and source=='semantic':
            data = json.loads(raw)['data']
            if not isinstance(data,list):
                raise ValueError('invalid links')
            raw = json.dumps({'data':[item[link[1]] for item in data[:SIZE] if item[link[1]]]})
        for r in records(source,raw):
            title = reading.clean(r.get('title'),400)
            date = str(r.get('published') or '')
            updated = str(r.get('updated') or date)
            if not title or not (r.get('doi') or r.get('aliases')):
                continue
            if any(d and adapters.iso(d)>today for d in (date,updated)):
                trace['future'] += 1
                continue
            d = r.get('doi','')
            aliases = (['doi:'+d] if d else [])+r.get('aliases',[])
            rows.append(dict(id=aliases[0],aliases=aliases,doi=d,title=title,abstract=reading.clean(r.get('abstract'),3200),
                             kind='patent' if source in PATENTS else 'paper',sources=[source],published=date,
                             updated=updated,version=r.get('version',0),references=r.get('references',[])[:400],
                             url='https://doi.org/'+quote(d,safe='/') if d else r['url']))
        trace['count'] = len(rows)
    except (HTTPException,OSError,ValueError,KeyError,TypeError,AttributeError,IndexError,ET.ParseError) as exc:
        trace['error'] = sources.reason(exc)
        rows = []
    return trace,rows


def merge(rows):
    # Bridge identifiers from different adapters, never unify different DOIs by title alone.
    groups = []
    for row in rows:
        peers = [r for r in groups if set(r['aliases']).intersection(row['aliases']) and
                 not (r['doi'] and row['doi'] and r['doi']!=row['doi'])]
        for prev in peers:
            if prev['doi'] and row['doi'] and row['doi']!=prev['doi']:
                continue
            groups.remove(prev)
            if prev['doi'] or not row['doi']:
                row,prev = prev,row
            for key in ('sources','aliases','references'):
                row[key] = list(dict.fromkeys(row[key]+prev[key]))
            row['abstract'] = max(row['abstract'],prev['abstract'],key=len)
            row['version'] = max(row['version'],prev['version'])
            row['updated'] = max(row['updated'],prev['updated'])
            row['published'] = min(filter(None,[row['published'],prev['published']]),default='')
        groups.append(row)
    ids = {a:r['id'] for r in groups for a in r['aliases']}
    for row in groups:
        row['references'] = row['references'][:400]
        row['links'] = sorted({ids[a] for a in row['references'] if a in ids and ids[a]!=row['id']})
    return groups


def scan(topic, idea='', page=1, recent=False, fetch=None, *, only_patents=False):
    topic = public(topic)
    idea = public(idea) if idea else ''
    if type(page) is not int or not 1<=page<=10 or type(recent) is not bool:
        raise reading.Problem('请检查页码与排序。')
    now = datetime.now(timezone.utc).isoformat()
    q = translate(topic)
    if idea:
        q += ' '+translate(idea)
    # PMC is cursor-based. Do not accidentally label page 1 as a later page.
    names = () if only_patents else (PAPERS if page==1 else PAPERS[:-1])
    if idea or only_patents:
        names += PATENTS if page==1 else ('s2pat',)
    with ThreadPoolExecutor(max_workers=len(names)) as pool:
        calls = [pool.submit(collect,n,q,page,recent,fetch or reading.fetch,now[:10]) for n in names]
        results = [call.result() for call in calls]
    trace = [t for t,_ in results]
    terms = words(translate(idea or topic))
    rows = merge([r for _,items in results for r in items])
    relevance.rank(rows, translate(topic), translate(idea), recent=recent)
    errors = sum(bool(t['error']) for t in trace)
    return dict(topic=topic,idea=idea,page=page,recent=recent,terms=terms,at=now,rows=rows,trace=trace,
                onlyPatents=only_patents,
                status='failed' if errors==len(names) else 'partial' if errors else 'ok')


def claims(row):
    code = row['id'].removeprefix('pat:')
    if row['kind']!='patent' or 's2pat' not in row['sources'] or not patents.CODE.fullmatch(code):
        raise reading.Problem('这条记录没有可读取的权项索引。')
    url = patents.detail(code)
    try:
        data = json.loads(reading.fetch(url))
    except (HTTPException,OSError,ValueError) as exc:
        raise reading.Problem('未取回权项：'+sources.reason(exc)+'。题录仍保留。') from exc
    if not isinstance(data,dict) or data.get('ucid')!=code:
        raise reading.Problem('返回的公开号不匹配，未展示权项。')
    body = data.get('claims')
    if not isinstance(body,str) or not body.strip():
        raise reading.Problem('该索引只有题录或摘要，未返回权项。')
    if len(body)>100_000:
        raise reading.Problem('权项超过 10 万字符，未截断展示，请打开来源核对。')
    return dict(code=code,url=url,claims=body,at=datetime.now(timezone.utc).isoformat())


def paper_id(row):
    for alias in row['aliases']:
        if re.fullmatch(r's2:[a-fA-F0-9]{40}',alias):
            return alias[3:]
        if re.fullmatch(r'arxiv:\d{4}\.\d{4,5}',alias):
            return alias.upper()
        if re.fullmatch(r'MED:\d+',alias):
            return 'PMID:'+alias[4:]
    if doi(row['doi']):
        return 'DOI:'+row['doi']
    raise reading.Problem('没有可查引文的论文编号。')


def links(result, seed, direction):
    if seed['kind']!='paper' or direction not in ('references','citations','patents'):
        raise reading.Problem('请选择论文和引文方向。')
    identity = paper_id(seed)
    key = quote(identity,safe=':')
    if direction=='patents':
        source,field = 's2pat',None
        url = patents.BASE+'outbound-citations/'+key+'?'+urlencode(dict(limit=SIZE,fields=patents.FIELDS))
    else:
        source = 'semantic'
        field = 'citedPaper' if direction=='references' else 'citingPaper'
        url = 'https://api.semanticscholar.org/graph/v1/paper/'+key+'/'+direction+'?'+urlencode(
            dict(limit=SIZE,fields='title,abstract,externalIds,year,publicationDate'))
    now=datetime.now(timezone.utc).isoformat()
    trace,raw=collect(source,identity,1,False,reading.fetch,now[:10],link=(url,field))
    rows=[r for r in merge(raw[:SIZE]) if set(seed['aliases']).isdisjoint(r['aliases'])]
    relevance.rank(rows, translate(result['topic']), translate(result['idea']))
    trace['count']=len(rows)
    return dict(topic=result['topic'],idea=result['idea'],terms=result['terms'],at=now,recent=False,page=1,
                direction=direction,trace=[trace],status='failed' if trace['error'] else 'ok',rows=[seed]+rows)
