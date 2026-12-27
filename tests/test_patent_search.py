import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

from agent import reading, topics
from tests.test_topics import scan
from tests.test_web import WebTests as _WebTests


def fake(url):
    if 'ebi.ac.uk' in url:
        raise HTTPError(url,503,'no',{},None)
    if '/patent/search?' in url:
        return b'{"data":[{"ucid":"US123456A1","title":"Matrix optimizer","publicationDate":"2022-04-21","abstract":"An optimizer"}]}'
    if '/patent/US123456A1?' in url:
        return b'{"ucid":"US123456A1","claims":"1. A matrix optimizer for neural networks.\\n2. The system of claim 1, using momentum."}'
    raise AssertionError('unexpected request')


class Patents(unittest.TestCase):
    setUp = _WebTests.setUp
    request = _WebTests.request

    def test_paper_links_both_ways_and_citing_patents(self):
        library=self.srv.jobs.topics=topics.Library(self.storage.parent,scan)
        seed=library.search('graph')
        i=next(i for i,p in enumerate(seed['rows']) if p['doi']=='10.1234/a')
        args=dict(token=seed['token'],index=i,confirmed=True,query='PRIVATE',url='https://bad.invalid')
        path='/api/topics/links'
        for direction,key in [('references','citedPaper'),('citations','citingPaper')]:
            external=dict(paperId='b'*40,title='Neighbour',externalIds={'DOI':'10.2000/new'})
            own=dict(paperId='a'*40,title='Self')
            raw=json.dumps({'data':[{key:v} for v in [external,own,external,None]]}).encode()
            with patch.object(reading,'fetch',return_value=raw) as get:
                code,r=self.request(path,dict(args,direction=direction))
                self.assertEqual(code,200)
                self.assertEqual(r['direction'],direction)
                self.assertEqual(len(r['rows']),2)
                self.assertEqual(r['rows'][0],seed['rows'][i])
                self.assertEqual(r['rows'][1]['doi'],'10.2000/new')
                self.assertIn('/'+direction+'?',get.call_args.args[0])
                self.assertNotIn('PRIVATE',str(get.call_args))
                self.assertNotIn('graph?',str(get.call_args))
                self.assertEqual(self.request('/api/topics/follow',dict(token=r['token'],confirmed=True))[0],400)
                self.assertEqual(self.request('/api/topics/read',dict(token=r['token'],indices=[0,1]))[0],200)
        with patch.object(reading,'fetch',return_value=b'{"data":[{"title":"Test","ucid":"US123456A1"}]}') as get:
            code,r=self.request(path,dict(args,direction='patents'))
            self.assertEqual(code,200)
            self.assertEqual(r['rows'][1]['kind'],'patent')
            self.assertIn('/patent/outbound-citations/',get.call_args.args[0])
            self.assertEqual(self.request(path,dict(args,direction='other'))[0],400)
            self.assertEqual(self.request(path,dict(args,direction='patents',confirmed=False))[0],400)
            self.assertEqual(get.call_count,1)
        with patch.object(reading,'fetch',side_effect=TimeoutError()):
            code,r=self.request(path,dict(args,direction='citations'))
            self.assertEqual(code,200)
            self.assertEqual(r['status'],'failed')
            self.assertEqual(r['rows'],[seed['rows'][i]])
            self.assertEqual(library._get(seed['token'])['rows'],seed['rows'])

    def test_only_patents_confirmation_and_scoped_detail(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(reading,'fetch',side_effect=fake) as fetch:
            self.srv.jobs.topics=topics.Library(Path(tmp))
            url='/api/topics/'
            self.assertEqual(self.request(url+'patents',dict(topic='matrix optimizer'))[0],400)
            fetch.assert_not_called()
            code,r=self.request(url+'patents',dict(topic='matrix optimizer',confirmed=True))
            self.assertEqual(code,200)
            self.assertEqual(r['status'],'partial')
            self.assertEqual([t['source'] for t in r['trace']],['epmc','s2pat'])
            self.assertEqual([p['id'] for p in r['rows']],['pat:US123456A1'])
            self.assertEqual(fetch.call_count,2)
            params=dict(token=r['token'],index=0,confirmed=True,url='https://invalid.invalid',id='US111111B2')
            self.assertEqual(self.request(url+'follow',params)[0],400)
            for bad in [dict(index=-1),dict(index=False),dict(index=1),dict(token='expired'),dict(confirmed=False)]:
                self.assertEqual(self.request(url+'claims',dict(params,**bad))[0],400)
            self.assertEqual(fetch.call_count,2)
            code,data=self.request(url+'claims',params)
            self.assertEqual(code,200)
            self.assertEqual(data['code'],'US123456A1')
            self.assertIn('claim 1',data['claims'])
            self.assertNotIn('claims',str(r['rows'][0].get('abstract')))
            self.assertNotIn('invalid.invalid',str(fetch.call_args))
            self.assertFalse(list(Path(tmp).iterdir()))

    def test_mismatch_and_failure_preserve_candidates(self):
        with patch.object(reading,'fetch',side_effect=fake):
            code,r=self.request('/api/topics/patents',dict(confirmed=True,topic='matrix',page=2))
        self.assertEqual(code,200)
        self.assertEqual(len(r['trace']),1)
        self.assertIn('offset=15',r['trace'][0]['url'])
        params=dict(confirmed=True,token=r['token'],index=0)
        for reply in [dict(ucid='US111111B2',claims='secret'),dict(ucid='US123456A1',claims=None),
                      dict(ucid='US123456A1',claims='a'*100001)]:
            with patch.object(reading,'fetch',return_value=json.dumps(reply).encode()):
                code,body=self.request('/api/topics/claims',params)
                self.assertEqual(code,400)
                self.assertNotIn('secret',str(body))
        with patch.object(reading,'fetch',side_effect=HTTPError('url',503,'private',{},None)):
            code,body=self.request('/api/topics/claims',params)
            self.assertEqual(code,400)
            self.assertIn('503',body['error'])
            self.assertNotIn('private',str(body))

    def test_network_failure_is_not_zero(self):
        with patch.object(reading,'fetch',side_effect=TimeoutError()):
            code,r=self.request('/api/topics/patents',dict(topic='matrix',confirmed=True))
            self.assertEqual(code,200)
            self.assertEqual(r['status'],'failed')
            self.assertEqual(r['rows'],[])
            self.assertTrue(all(t['error'] for t in r['trace']))


del _WebTests
