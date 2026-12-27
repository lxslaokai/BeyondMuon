"""Fixed public search adapters. Never dereference a user-provided URL."""
from html.parser import HTMLParser
import json
import re
from threading import Lock
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from . import scout

LABELS = {'arxiv': 'arXiv', 'crossref': 'Crossref', 'patents': 'Google Patents',
          'epmc': 'Europe PMC · 专利', 's2pat': 'Semantic Scholar · 专利', 'github': 'GitHub'}
REPO = r'[a-zA-Z0-9][a-zA-Z0-9-]{0,38}/[a-zA-Z0-9_.-]{1,100}'
_arxiv_lock = Lock()
_arxiv_after = 0.


def topic(value):
    text = ' '.join(value.split()) if isinstance(value, str) else ''
    if not 2 <= len(text) <= 240 or not re.search(r'\w', text):
        raise ValueError('请填写 2 至 240 字的研究方向、论文题名或公开 GitHub 仓库地址。')
    if '://' in text or text.lower().startswith(('github.com/', 'www.github.com/')):
        match = re.fullmatch(r'(?:https://)?(?:www\.)?github\.com/(' + REPO + r')/?', text, re.I)
        slug = match.group(1).removesuffix('.git') if match else ''
        if not slug or slug.split('/')[1] in {'', '.', '..'}:
            raise ValueError('请使用公开仓库主页 https://github.com/作者/仓库，不要带令牌或其他参数。')
        return 'https://github.com/' + slug, slug
    return text, None


def fetch(url):
    req = Request(url, headers={'User-Agent': 'BeyondMuon-Research/2.0 (course literature search)'})
    with urlopen(req, timeout=12) as response:
        return response.read(4_000_000)


def reason(exc):
    if isinstance(exc, HTTPError):
        return f'HTTP {exc.code} ' + {401: '鉴权失败', 403: '访问受限', 404: '资源不存在',
                                      429: '请求限流', 500: '检索服务内部错误', 502: '网关错误',
                                      503: '服务暂不可用', 504: '网关超时'}.get(exc.code, '请求失败')
    if timed_out(exc):
        return '请求超时'
    if isinstance(exc, OSError):
        return '网络连接失败'
    return '响应格式无效'


def timed_out(exc):
    return isinstance(exc, TimeoutError) or (isinstance(exc, URLError) and isinstance(exc.reason, TimeoutError))


def retryable_search(exc):
    if isinstance(exc, HTTPError):
        return exc.code in (500, 502, 503, 504) and not (exc.headers and exc.headers.get('Retry-After'))
    return timed_out(exc)


class _Meta(HTMLParser):
    description = ''

    def handle_starttag(self, tag, attrs):
        fields = dict(attrs)
        if tag == 'meta' and (fields.get('property') == 'og:description' or fields.get('name') == 'description'):
            self.description = fields.get('content', '')


def repo_info(slug):
    if not re.fullmatch(REPO, slug) or slug.split('/')[1] in {'.', '..'}:
        raise ValueError('仓库地址无效')
    url = 'https://github.com/' + slug
    try:
        data = json.loads(fetch('https://api.github.com/repos/' + slug))
        desc = data.get('description') or ' '.join(data.get('topics', [])[:6])
        via = 'GitHub API'
    except (OSError, ValueError) as exc:
        parser = _Meta()
        parser.feed(fetch(url).decode('utf-8', 'replace'))
        if not parser.description:
            raise ValueError('仓库简介不可读') from exc
        desc = parser.description.removesuffix(' - ' + slug)
        via = f'GitHub 公开网页（API {reason(exc)}）'
    return dict(name=slug, url=url, description=scout.clean(desc)[:260], via=via)


def search(source, query):
    global _arxiv_after
    if source == 'epmc':
        terms = ' '.join(re.findall(r'\w+', query))
        args = urlencode(dict(query=f'SRC:PAT AND ({terms})', format='json', pageSize=15))
        data = json.loads(fetch('https://www.ebi.ac.uk/europepmc/webservices/rest/search?' + args))
        return [(r['title'], 'https://europepmc.org/article/PAT/' + r['id'], r.get('pubYear', ''), '')
                for r in data['resultList']['result'] if r.get('source') == 'PAT' and r.get('title')]
    if source == 'arxiv':
        with _arxiv_lock:
            time.sleep(max(0., _arxiv_after - time.monotonic()))
            _arxiv_after = time.monotonic() + 3.2
            return list(scout.arxiv(query, get=fetch))
    if source not in ('crossref', 's2pat', 'patents'):
        raise ValueError('未知检索源')
    return list(scout.TOOLS['s2pat' if source=='patents' else source](query, get=fetch))
