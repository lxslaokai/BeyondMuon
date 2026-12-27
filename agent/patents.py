"""Public patent metadata. Only a validated publication ID may select a detail URL."""
import json
import re
from urllib.parse import urlencode

BASE = 'https://api.semanticscholar.org/graph/v1/patent/'
CODE = re.compile(r'[A-Z]{2}(?=[A-Z0-9]*\d)[A-Z0-9]{4,25}')
FIELDS = 'title,abstract,publicationDate'


def url(query, start=0, size=15):
    return BASE+'search?'+urlencode(dict(query=query, offset=start, limit=size, fields=FIELDS))


def detail(code):
    if not isinstance(code, str) or not CODE.fullmatch(code):
        raise ValueError('invalid publication number')
    return BASE+code+'?fields='+FIELDS+',claims'


def parse(raw):
    data = json.loads(raw)
    rows = data['data']
    if not isinstance(rows, list) or 'error' in data:
        raise ValueError('invalid patent search response')
    valid = False
    for row in rows:
        code = row.get('ucid')
        title = row.get('title')
        if not (isinstance(code,str) and CODE.fullmatch(code) and isinstance(title,str) and title.strip()):
            continue
        valid = True
        day = row.get('publicationDate') or ''
        yield 'pat:'+code, detail(code), title, row.get('abstract') or '', day, day, 0
    if rows and not valid:
        raise ValueError('no valid publication numbers')
