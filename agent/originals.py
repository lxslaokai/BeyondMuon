"""Resolve one job reference. No client URLs, model credentials or search terms."""
from datetime import datetime, timezone
from hashlib import sha256
from http.client import HTTPException
import re
import unicodedata
from urllib.request import Request, build_opener
from xml.etree.ElementTree import ParseError

from . import adviser, catalog, patents, reading, sources

PDF_LIMIT = 12 * 1024 * 1024
DOCUMENT_LIMIT = 8
ARXIV = r'\d{4}\.\d{4,5}(?:v[1-9]\d{0,3})?'


def _title(text):
    return re.sub(r'[\W_]+', '', unicodedata.normalize('NFKC', text).casefold())


def _identity(paper, title, expected):
    first = next((p['text'] for p in paper['textPages'] if p['page'] == 1), '')
    mark = re.search(r'\barxiv\s*:\s*(' + ARXIV + r')\b', first, re.I) if expected else None
    if mark:
        actual = mark[1].lower()
        if expected != actual and not ('v' not in expected and actual.split('v')[0] == expected):
            raise reading.Problem('PDF 首页的 arXiv 编号或版本与题录不一致，未加入。')
        return '首页编号一致 · arXiv:'+actual
    name = _title(title)
    if len(name) >= 12 and name in _title(first[:1600]):
        return '首页题名匹配 · 版本未核'
    raise reading.Problem('无法从 PDF 首页核对题名或编号，未加入。请检查文件及文字层。')


def target(row):
    """The local preview and the fetcher must agree on the public identifier."""
    link = row.get('url') or ''
    if row['ref'].startswith('T'):
        match = re.fullmatch(re.escape(patents.BASE)+r'([A-Z0-9]+)(?:\?fields=[a-zA-Z,]+)?',link)
        if match and 's2pat' in row.get('sources', []) and patents.CODE.fullmatch(match[1]):
            return dict(kind='claims', id=match[1])
        return None
    match = re.fullmatch(r'https://arxiv\.org/abs/('+ARXIV+r')',link)
    if match:
        return dict(kind='pdf', id=match[1])
    doi = catalog.doi(link) if link.startswith('https://doi.org/') else ''
    return dict(kind='excerpt', id=doi) if doi else None


def _read(row, raw):
    source = target(row)
    if row['ref'].startswith('T'):
        if not source or raw is not None:
            raise reading.Problem('没有可读取的权项编号，请核对原始公报。')
        result = catalog.claims(dict(kind='patent',sources=row['sources'],id='pat:'+source['id']))
        return dict(kind='claims',identity='索引公开号一致 · 待核公报',**result)

    if not source:
        raise reading.Problem('未识别可信的论文编号。')
    link = row['url']
    arxiv = source['id'] if source['kind']=='pdf' else ''
    local = raw is not None
    if not local and source['kind']=='excerpt':
        paper = reading.enrich(dict(doi=source['id'],parts=[]))
        return dict(kind='excerpt',identity='正文 DOI 一致 · Europe PMC 节选',paper=paper,
                    url='https://europepmc.org/articles/'+paper['pmcid'])
    if not local:
        link = 'https://arxiv.org/pdf/'+arxiv
        req = Request(link, headers={'User-Agent':'BeyondMuon/9.5 (academic reading)'})
        with build_opener(adviser._NoRedirect).open(req,timeout=20) as response:
            raw = response.read(PDF_LIMIT+1)
    if len(raw)>PDF_LIMIT or not raw.startswith(b'%PDF-'):
        raise reading.Problem('未取得 12 MB 以内的有效 PDF，请检查原件。')
    # A temporary shelf reuses the isolated extractor without expiring any reading sessions.
    paper = reading.Shelf().pdf(raw,'')['papers'][0]
    return dict(kind='pdf',identity=_identity(paper,row['title'],arxiv),local=local,
                paper=paper,url=link,digest=sha256(raw).hexdigest())


def resolve(row, raw):
    try:
        result = _read(row,raw)
    except reading.Problem:
        raise
    except (HTTPException,OSError,ParseError,ValueError,TypeError,KeyError,AttributeError,IndexError) as exc:
        raise reading.Problem('读取失败：'+sources.reason(exc)+'。已保留题录，可单独重试。') from None
    result.setdefault('at',datetime.now(timezone.utc).isoformat())
    return dict(result,ref=row['ref'])
