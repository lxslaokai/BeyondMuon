"""Local, explainable triage of titles and abstracts, not a novelty classifier."""
import re
import unicodedata


LABELS = dict(priority='优先复核', possible='可能相关', unknown='信息不足', weak='弱相关')
STOP = set('a an the on for of or in and with from using based by how beyond into to via official code implementation'.split())
FILLER = set('delving delve deep deeper analysis extensions extension survey study review comparison approach towards'.split())
GENERAL = set('multimodal detection recognition framework network method model learning system application'.split())
FORMS = {w+'s': w for w in ('network','model','optimizer','parameter','gradient','update','root','value',
                            'method','system','transformer','node','graph','detector','ray','modality','muon')}
FORMS.update(modalities='modality', optimisers='optimizer', optimiser='optimizer', neighbour='neighbor',
             neighbours='neighbor', neighbors='neighbor', matrices='matrix', orthogonalisation='orthogonalization')
PHYSICS = set('tomography cosmic particle collider synchrotron fusion decay detector muography neutrino isotope nuclear radiation'.split())
OPTIMIZER = set('optimizer gradient preconditioning preconditioner orthogonalized orthogonalization adam adamw schulz'.split())


def tokens(text):
    text = unicodedata.normalize('NFKC',text).casefold()
    return [FORMS.get(t,t) for t in re.findall(r'[a-z0-9]+|[\u4e00-\u9fff]+', text)]


def terms(text):
    return list(dict.fromkeys(t for t in tokens(text) if len(t)>1 and t not in STOP))


def _matches(wanted, field):
    # English words must not match inside other words. CJK does not require whitespace.
    return [w for w in wanted if w in field or (w[0]>='\u4e00' and any(w in s for s in field))]


def _snippet(row):
    return row.get('snippet') or row.get('abstract') or ''


def optimizer_context(subject, rows, context=''):
    if 'muon' not in subject or PHYSICS.intersection(subject):
        return False
    if OPTIMIZER.intersection(subject) or OPTIMIZER.intersection(tokens(context)):
        return True
    # A single ambiguous word is not a domain. An exact source title can supply context.
    return len(subject)>1 and any(terms(r['title'])==subject and OPTIMIZER.intersection(tokens(_snippet(r)))
                                  for r in rows)


def rank(rows, topic, mechanism='', *, recent=False, context='', queries=None):
    """Annotate deduplicated rows. Keep low-signal and cross-domain records available."""
    subject = terms(topic)
    specific = set(subject)-FILLER-GENERAL or set(subject)-FILLER
    optimizer = optimizer_context(subject,rows,context+' '+mechanism)
    if optimizer:
        specific = {'muon'} | (specific-OPTIMIZER)
    for row in rows:
        technique = terms(mechanism if queries is None else ' '.join(queries.get(h,'') for h in row['hits']))
        wanted = list(dict.fromkeys(subject+technique+(['optimizer'] if optimizer else [])))
        title, body = set(tokens(row['title'])), set(tokens(_snippet(row)))
        head, abstract = _matches(wanted,title), _matches(wanted,body)
        found = set(head+abstract)
        domain = specific & found
        requested = set(technique)-set(subject)-FILLER
        method = requested & found
        row['topicMatches'] = [w for w in subject if w in found]
        row['matches'] = [w for w in (technique or subject) if w in found]
        exact = len(subject)>1 and terms(row['title'])==subject
        physics = PHYSICS & (title|body)
        opt = OPTIMIZER & (title|body)
        if optimizer and 'muon' in found and physics and not exact:
            level = 'unknown' if opt else 'weak'
            reason = '同名物理语境：'+'、'.join(sorted(physics)[:3])+('，与优化术语混用' if opt else '，未见优化器语境')
        elif exact and domain:
            level, reason = 'priority', '与检索题名一致'
        elif optimizer and 'muon' in found and opt:
            level, reason = 'priority', 'Muon 与优化技术共现：'+'、'.join(sorted(opt)[:3])
        elif optimizer and 'muon' in found:
            level, reason = 'unknown', '只有同名词，无法确定是否指优化器'
        elif domain and requested and method!=requested:
            level, reason = 'possible', '命中课题，技术词未全部匹配'
        elif domain and (method or len(domain)>=2 or (len(specific)==1 and not technique and not optimizer)):
            level, reason = 'priority', '课题与技术词共现' if method else '命中核心课题词'
        elif domain:
            level, reason = 'possible', '命中部分课题词，技术关系待核对'
        elif len(method-GENERAL)>=2:
            level, reason = 'possible', '技术词相近，研究对象未匹配'
        elif method:
            level, reason = 'weak', '仅见技术词，未匹配研究对象'
        elif found:
            level, reason = 'weak', '仅见背景词或题名套话'
        elif not body:
            level, reason = 'unknown', '仅有题录，未命中核心词'
        else:
            level, reason = 'weak', '题名和摘要片段未命中核心词'
        score = (100*int(exact) + 6*len(domain) + 3*len(domain & set(head)) + 2*len(method)
                 + len(method & set(head)) + int(optimizer and bool(opt)))
        anchored = bool(domain) and level in ('priority','possible')
        row['relevance'] = dict(level=level, label=LABELS[level], reason=reason, title=head,
                                abstract=abstract, anchored=anchored)
        row['score'] = score if level in ('priority','possible') else 0
        row['features'] = [w for w in wanted if w in found and w not in FILLER]

    def order(row):
        return (list(LABELS).index(row['relevance']['level']),-row['score'], -len(row['sources']),
                -len(row.get('hits',[])), not _snippet(row), row['title'].casefold())

    rows.sort(key=order)
    if recent:
        rows.sort(key=lambda r:r['updated'], reverse=True)
    return rows
