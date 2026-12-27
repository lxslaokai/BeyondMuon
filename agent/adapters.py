"""Public metadata parsers. No bundled topic, watchlist or scheduled search."""
from datetime import date
import json
import re
from urllib.parse import urlencode
from xml.etree import ElementTree as ET

from . import patents, reading


def iso(value):
    # A year or year-month is not an exact publication day.
    if not re.fullmatch(r'\d{4}(-\d\d(-\d\d)?)?', value):
        raise ValueError('date')
    date.fromisoformat(value + {4:'-01-01', 7:'-01', 10:''}[len(value)])
    return value


class Arxiv:
    def parse(self, raw):
        if b'<!DOCTYPE' in raw or b'<!ENTITY' in raw:
            raise ValueError('XML')
        root = ET.fromstring(raw)
        if root.tag != '{http://www.w3.org/2005/Atom}feed':
            raise ValueError('feed')
        for entry in root.findall('{*}entry'):
            match = re.fullmatch(r'https?://arxiv.org/abs/(\d{4}\.\d{4,5})v(\d+)', entry.findtext('{*}id', ''))
            if not match:
                raise ValueError('arXiv id')
            number, version = match.groups()
            yield ('arxiv:'+number, 'https://arxiv.org/abs/'+number+'v'+version, entry.findtext('{*}title'),
                   entry.findtext('{*}summary'), entry.findtext('{*}published')[:10],
                   entry.findtext('{*}updated')[:10], int(version))


class EuropePMC:
    patent = True

    def url(self, query):
        # P_PDATE_D caused HTTP 503 even on otherwise valid patent queries.
        return reading.PMC+'search?' + urlencode(dict(query=query, format='json', pageSize=40))

    def parse(self, raw):
        for p in json.loads(raw)['resultList']['result']:
            code = p['id']
            if p['source']=='PAT' and re.fullmatch(r'[A-Z]{2}[A-Z0-9]{4,25}', code):
                day = p.get('firstPublicationDate') or p.get('pubYear') or ''
                yield 'pat:'+code, 'https://europepmc.org/article/PAT/'+code, p.get('title'), '', day, day, 0


class SemanticPatents:
    patent = True
    url = staticmethod(patents.url)
    parse = staticmethod(patents.parse)


def adapter(name):
    factory = {'arxiv':Arxiv, 'epmc':EuropePMC, 's2pat':SemanticPatents}
    if name not in factory:
        raise ValueError('unknown source')
    return factory[name]()
