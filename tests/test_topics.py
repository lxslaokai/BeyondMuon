from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from agent import catalog, topics
from tests.test_catalog import fake
from tests.test_web import WebTests as _WebTests


def scan(*args, **kwargs):
    return catalog.scan(*args, **kwargs, fetch=fake)


class Tracking(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name)
        self.t = topics.Library(self.path, scan)

    def test_explicit_tracking_and_failure_keeps_evidence(self):
        r = self.t.search('graph learning')
        self.assertEqual(self.t.listing(), [])
        self.assertFalse(list(self.path.iterdir()))
        key = self.t.follow(r['token'])
        other = self.t.follow(self.t.search('vision learning')['token'])
        self.assertNotEqual(key,other)
        self.assertEqual(len(self.t.listing()),2)
        restarted = topics.Library(self.path,scan)
        self.assertTrue(all(a['change']=='baseline' for a in restarted.open(other)['rows']))
        self.assertEqual(restarted.due(),[])
        self.assertEqual(set(restarted.due(10**10)),{key,other})
        r2 = restarted.refresh(key)
        self.assertTrue(all(a['change']=='known' for a in r2['rows']))
        restarted.scanner = lambda *a,**kw: catalog.scan(*a,**kw,fetch=lambda _:b'?')
        failed = restarted.refresh(key)
        self.assertTrue(failed['fallback'])
        self.assertEqual(failed['status'],'failed')
        self.assertEqual(len(failed['rows']),3)
        self.assertEqual(len(restarted.open(key)['runs']),3)
        restarted.pause(key,True)
        self.assertEqual(restarted.due(10**10),[other])
        self.assertEqual(restarted.open(key)['topic'],'graph learning')

    def test_version_is_scoped_and_not_lost_when_source_drops(self):
        result = self.t.search('graph learning')
        key = self.t.follow(result['token'])
        def replacement(*a,**kw):
            r = scan(*a,**kw)
            next(v for v in r['rows'] if v['version'])['version'] = 3
            return r
        self.t.scanner = replacement
        self.assertEqual([v['change'] for v in self.t.refresh(key)['rows']].count('revised'),1)
        self.assertEqual([v['change'] for v in self.t.refresh(key)['rows']].count('revised'),0)
        with self.assertRaises(ValueError):
            self.t.open('../audit')


class Api(unittest.TestCase):
    setUp = _WebTests.setUp
    request = _WebTests.request

    def test_untrusted_payloads_and_handoff(self):
        url = '/api/topics/'
        self.srv.jobs.topics = topics.Library(self.storage.parent,scan)
        self.assertEqual(self.request(url+'search',{'topic':'testing'})[0],400)
        code, r = self.request(url+'search',{'topic':'graph learning','confirmed':True})
        self.assertEqual(code,200)
        self.assertEqual(self.request(url+'follow',{'token':r['token']})[0],400)
        pick = {'token':r['token'],'indices':[0,1],'title':'private data'}
        code, reading = self.request(url+'read',pick)
        self.assertEqual(code,200)
        self.assertEqual(len(reading['papers']),2)
        self.assertNotIn('private data',str(reading))
        self.assertEqual(self.request(url+'read',dict(pick,indices=[-1]))[0],400)
        self.srv.jobs.settings = None
        self.assertEqual(self.request(url+'list')[0],403)
        self.assertEqual(self.request(url+'search',{'topic':'testing','confirmed':True})[0],403)

del _WebTests
