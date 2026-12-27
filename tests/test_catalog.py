import json
import unittest
from urllib.parse import parse_qs, urlsplit
from urllib.error import HTTPError

from agent import catalog


def fake(url):
    host = urlsplit(url).hostname
    if host == 'export.arxiv.org':
        return b'''<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Graph networks</title>
        <id>https://arxiv.org/abs/2501.12345v2</id><published>2025-01-01</published>
        <updated>2025-03-02</updated><summary>Node sampling</summary></entry></feed>'''
    if host == 'api.crossref.org':
        reply = {'message':{'items':[
            {'DOI':'10.1234/A', 'title':['Graph networks'], 'reference':[{'DOI':'10.1000/B'}]},
            {'DOI':'10.1234/C', 'title':['Graph networks']},
            {'DOI':'10.1234/Z', 'title':['Future'], 'published':{'date-parts':[[2099,1,1]]}}]}}
    elif host == 'api.openalex.org':
        reply = {'results':[{'title':'Graph networks','id':'https://openalex.org/W123',
                 'doi':'https://doi.org/10.1234/a','abstract_inverted_index':{'sampling':[1],'Node':[0]}}]}
    elif host == 'api.semanticscholar.org' and '/patent/' in url:
        raise HTTPError(url, 429, 'Busy', {}, None)
    elif host == 'api.semanticscholar.org':
        reply = {'data':[{'title':'Graph networks','paperId':'a'*40,
                          'externalIds':{'DOI':'10.1234/a','ArXiv':'2501.12345'}}]}
    elif host == 'www.ebi.ac.uk' and 'SRC%3APAT' not in url:
        reply = {'resultList':{'result':[{'source':'MED','id':'123','doi':'10.1000/b','title':'Graph sampling'}]}}
    else:
        raise HTTPError(url,503,'Unavailable',{},None)
    return json.dumps(reply).encode()


class Catalog(unittest.TestCase):
    def test_patent_search_and_identity(self):
        def fetch(url):
            if '/patent/search?' in url:
                return json.dumps({'data':[
                    dict(ucid='US123456A', title='Shared', publicationDate='2023-06-10', abstract='matrix'),
                    dict(ucid='../detail', title='Bad id'),
                    dict(ucid='US123456B2', title='Shared', publicationDate='2025-01-01'),
                    dict(ucid='US123457B2', title='Future', publicationDate='2099-04-12')]}).encode()
            if 'SRC%3APAT' in url:
                self.assertNotIn('P_PDATE_D',url)
                return b'{"resultList":{"result":[{"source":"PAT","id":"US123456A","title":"Shared","pubYear":"2023"}]}}'
            return fake(url)
        r=catalog.scan('matrix','optimizer',fetch=fetch)
        self.assertEqual(len(r['trace']),7)
        self.assertNotIn('xhr/query',str(r['trace']))
        patents={p['id']:p for p in r['rows'] if p['kind']=='patent'}
        self.assertEqual(set(patents),{'pat:US123456A','pat:US123456B2'})
        self.assertEqual(set(patents['pat:US123456A']['sources']),{'epmc','s2pat'})
        self.assertEqual(patents['pat:US123456A']['abstract'],'matrix')
        self.assertEqual(r['trace'][-1]['future'],1)
        page=catalog.scan('matrix','optimizer',page=2,fetch=fetch)
        self.assertIn('offset=15',page['trace'][-1]['url'])
        self.assertEqual(page['trace'][-1]['source'],'s2pat')

    def test_patent_error_is_not_a_zero_hit(self):
        r=catalog.scan('graph','attention',fetch=fake)
        self.assertIn('429',r['trace'][-1]['error'])
        self.assertNotIn('s2pat',str(catalog.scan('graph',fetch=fake)))
        for raw in (b'{"error":"bad request"}', b'{"data":{}}', b'{"data":[{"paperId":"123"}]}'):
            trace,_=catalog.collect('s2pat','test',1,False,lambda url:raw,'2026-12-18')
            self.assertTrue(trace['error'])
        trace,rows=catalog.collect('s2pat','test',1,False,lambda url:b'{"data":[]}', '2026-12-18')
        self.assertFalse(trace['error'])
        self.assertEqual(rows,[])

    def test_domain_and_mechanism_before_generic_matches(self):
        def fetch(url):
            if 'crossref' not in url:
                raise TimeoutError()
            titles=['Multimodal financial fraud detection with missing modality',
                    'Missing-Modality Feature Imputation for Depression Detection']
            return json.dumps({'message':{'items':[dict(title=[t],DOI='10.1234/'+str(i)) for i,t in enumerate(titles)]}}).encode()
        r = catalog.scan('multimodal depression detection','missing modality',fetch=fetch)
        self.assertIn('Depression',r['rows'][0]['title'])
        self.assertIn('depression',r['rows'][0]['topicMatches'])
        self.assertEqual(len(r['rows']),2)

    def test_merged_provenance_citations_and_conflicting_dois(self):
        r = catalog.scan('graph networks', 'node sampling', fetch=fake)
        self.assertEqual(r['status'],'partial')
        self.assertEqual(len(r['rows']),3)
        row = next(x for x in r['rows'] if x['doi']=='10.1234/a')
        self.assertEqual(len(row['sources']),4)
        self.assertEqual(row['version'],2)
        self.assertEqual(row['links'],['doi:10.1000/b'])
        self.assertEqual(set(row['matches']),{'node','sampling'})
        self.assertEqual(sum(t['future'] for t in r['trace']),1)
        self.assertEqual(sum('503' in t['error'] for t in r['trace']),1)
        self.assertEqual(sum('429' in t['error'] for t in r['trace']),1)
        self.assertIn('node sampling',r['trace'][0]['query'])

    def test_paging_and_no_user_destinations(self):
        r = catalog.scan('多模态抑郁',page=2,fetch=fake)
        self.assertEqual(len(r['trace']),4)
        urls = {t['source']:parse_qs(urlsplit(t['url']).query) for t in r['trace']}
        self.assertEqual(urls['crossref']['offset'],[str(catalog.SIZE)])
        self.assertEqual(urls['semantic']['offset'],[str(catalog.SIZE)])
        self.assertEqual(urls['openalex']['page'],['2'])
        self.assertIn('depression',urls['arxiv']['search_query'][0])
        for text in ['sk-'+'z'*16, 'http://localhost/test','!']:
            with self.assertRaises(ValueError):
                catalog.scan(text,fetch=fake)
        with self.assertRaises(ValueError):
            catalog.scan('valid',page=11,fetch=fake)

    def test_failure_is_not_absence(self):
        r = catalog.scan('speech analysis',fetch=lambda url:b'not json')
        self.assertEqual(r['status'],'failed')
        self.assertTrue(all(t['error'] for t in r['trace']))

    def test_recent_mode_and_distinct_patent_source(self):
        def fetch(url):
            if 'SRC%3APAT' in url:
                return b'{"resultList":{"result":[{"id":"US123456A","source":"PAT","title":"A probe","pubYear":"2023"}]}}'
            return fake(url)
        r = catalog.scan('graph', 'probe', recent=True,fetch=fetch)
        self.assertEqual(sum(x['kind']=='patent' for x in r['rows']),1)
        self.assertIn('lastUpdatedDate',str(r['trace']))
        self.assertIn('publication_date',str(r['trace']))
