from http.client import HTTPConnection
import json
import os
from pathlib import Path
import tempfile
import threading
import time
import unittest
from unittest.mock import Mock, patch

from agent import vault, web


class WebTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.storage = Path(temp.name) / 'model.dpapi'
        mock = patch('agent.vault.current_user', side_effect=lambda: vault.Store(self.storage))
        mock.start()
        self.addCleanup(mock.stop)
        self.srv = web.make_server(0)
        self.addCleanup(self.srv.server_close)
        self.addCleanup(self.srv.shutdown)
        threading.Thread(target=self.srv.serve_forever, args=(.02,), daemon=True).start()
        self.root = f'http://127.0.0.1:{self.srv.server_port}'

    def request(self, path, payload=None, **headers):
        conn = HTTPConnection('127.0.0.1', self.srv.server_port, timeout=3)
        body = None
        if payload is not None:
            body = json.dumps(payload).encode()
            headers = {'Origin': self.root, 'Content-Type': 'application/json', **headers}
        conn.request('GET' if body is None else 'POST', path, body, headers)
        r = conn.getresponse()
        data = r.read().decode('utf-8-sig')
        conn.close()
        if r.headers.get_content_type() == 'application/json':
            data = json.loads(data)
        return r.status, data

    def test_loopback_host_origin_and_static_allowlist(self):
        self.assertEqual(self.srv.server_address[0], '127.0.0.1')
        self.assertEqual(self.request('/api/jobs', {}, Origin='https://test.invalid')[0], 403)
        self.assertEqual(self.request('/api/demo', Host='evil.test')[0], 403)
        self.assertEqual(self.request('/../.git/config')[0], 404)
        self.assertEqual(self.request('/api/demo?margin=nan')[0], 400)
        self.assertEqual(self.request('/api/jobs', {'topic': 'http://example.org'})[0], 400)
        self.assertEqual(self.request('/api/jobs', {'topic': 'Graph', 'model': {'enabled': True, 'endpoint': 'https://other.example/v1'}})[0], 400)

    def test_browser_can_disconnect_during_a_response(self):
        handler = web.Handler.__new__(web.Handler)
        handler.request_version = 'HTTP/1.1'
        handler.requestline = 'GET /api/health HTTP/1.1'
        handler.command = 'GET'
        handler.wfile = Mock()
        handler.wfile.write.side_effect = [None, ConnectionAbortedError()]
        handler.reply(200, {'app':'BeyondMuon'})
        self.assertTrue(handler.close_connection)

    def test_public_assets_and_offline_report(self):
        self.assertEqual(self.request('/api/health')[1]['version'], web.VERSION)
        for path in ['/', '/sw.js', '/desk.js', '/topics.js', '/lens.js',
                     '/lens-ui.js', '/review.mjs', '/review-ui.mjs']:
            with self.subTest(path=path):
                code, content = self.request(path)
                self.assertEqual(code, 200)
                self.assertNotIn('/radar.js', content)
        self.assertEqual(self.request('/api/radar')[0], 404)
        self.assertEqual(self.request('/sample.json')[1]['mode'], 'demo')
        code, report = self.request('/api/demo/report')
        self.assertEqual(code, 200)
        self.assertIn('演示', report)

    def test_demo_export_follows_threshold(self):
        code, demo = self.request('/api/demo?margin=0.12')
        self.assertEqual((code, demo['winner']), (200, 'Short'))
        self.assertIn('0.12', self.request('/api/demo/report?margin=0.12')[1])

    def test_public_snapshots_do_not_depend_on_a_job_or_profile(self):
        with patch.object(self.srv.jobs.settings, 'public', side_effect=AssertionError), \
                patch.object(self.srv.jobs, 'history', side_effect=AssertionError):
            sample = self.request('/sample.json')
            demo = self.request('/api/demo')
            self.assertEqual(sample[0], demo[0])
            sample[1].pop('utc', None)
            demo[1].pop('utc', None)
            self.assertEqual(sample, demo)
            code, lab = self.request('/v5.json')
        self.assertEqual(code, 200)
        self.assertEqual(lab, web.research.public_lab())
        self.assertEqual(self.request('/evidence/v5/training.csv')[0], 404)
        self.assertEqual(self.request('/sample.json', {})[0], 404)

    def test_settings_write_requires_same_origin_and_explicit_save(self):
        for path in ('/api/settings/save', '/api/settings/clear'):
            self.assertEqual(self.request(path, {}, Origin='https://another.test')[0], 403)
            self.assertEqual(self.request(path)[0], 404)
        self.assertEqual(self.request('/api/settings/save', {'model': {}})[0], 400)
        self.assertFalse(self.storage.exists())

    @unittest.skipUnless(os.name == 'nt', 'requires Windows DPAPI')
    def test_profile_never_returns_a_key_or_sends_it_to_another_endpoint(self):
        key = 'unique-local-test-key'
        data = dict(enabled=True, name='mock', key=key, endpoint='https://unit.test/chat')
        code, info = self.request('/api/settings/save', {'model': data})
        self.assertEqual(code, 200)
        self.assertNotIn(key, str(info))
        self.assertEqual(self.request('/api/settings')[1], info)
        saved = info['saved']
        bad = dict(saved, endpoint='https://unit.test/other')
        self.assertEqual(self.request('/api/jobs', dict(topic='abc', model=bad))[0], 400)
        with patch('agent.sources.search', return_value=[]), patch('agent.adviser.propose', return_value=[]) as model:
            code, job = self.request('/api/jobs', dict(topic='graphs', model=saved))
            self.assertEqual(code, 202)
            path = '/api/jobs/' + job['id']
            for _ in range(100):
                state = self.request(path)[1]
                if state['status'] != 'running':
                    break
                time.sleep(.02)
            self.assertEqual(state['status'], 'done')
            self.assertEqual(model.call_args.args[0].key, key)
            for url in ('/api/jobs', path, path + '/report'):
                self.assertNotIn(key, str(self.request(url)))
        self.assertIsNone(self.request('/api/settings/clear', {})[1]['saved'])
        self.assertEqual(self.request('/api/jobs', dict(topic='abc', model=saved))[0], 400)
        self.assertFalse(self.storage.exists())

    def test_plan_is_local_read_only_and_job_wide(self):
        key = '1234567812345678'
        route = '/api/reading/plan?job='+key
        self.assertEqual(self.request(route)[0], 400)
        papers = [dict(ref='P01',url='https://arxiv.org/abs/2401.12345v2',snippet='private'),
                  dict(ref='P02',url='https://doi.org/10.1234/ABC'),
                  dict(ref='P03',url='https://arxiv.org.evil.invalid/abs/2401.12345')]
        url = 'https://api.semanticscholar.org/graph/v1/patent/US123456A1?fields=claims'
        patents = [dict(ref='T01',url=url,sources=['s2pat']),dict(ref='T02',url=url,sources=['epmc']),
                   dict(ref='T03',url=url.replace('123456A1','ABCDEF'),sources=['s2pat'])]
        self.srv.jobs.entries[key] = dict(status='done',result=dict(papers=papers,patents=patents))
        self.srv.jobs.documents[key] = {'P02':{'text':'private'}}
        with patch('agent.originals.resolve',side_effect=AssertionError), patch('agent.reading.fetch',side_effect=AssertionError):
            code,plan = self.request(route)
        self.assertEqual(code,200)
        self.assertEqual(plan,dict(limit=8,taken=['P02'],busy=False,targets={
            'P01':{'kind':'pdf','id':'2401.12345v2'},'P02':{'kind':'excerpt','id':'10.1234/abc'},
            'T01':{'kind':'claims','id':'US123456A1'}}))
        self.srv.jobs.loading.add(key)
        self.assertTrue(self.request(route)[1]['busy'])
        self.assertNotEqual(self.request(route,{})[0],200)

    def test_identify_only_the_same_installation(self):
        self.assertEqual(self.request('/api/health')[1]['version'], '10.2')
        self.assertTrue(web.same_instance(self.srv.server_port))
        with patch('agent.web.make_server', side_effect=OSError()):
            srv, port = web.locate(self.srv.server_port)
            self.assertIsNone(srv)
            self.assertEqual(port, self.srv.server_port)

    def test_analysis_capability_and_static_modules_are_not_a_remote_api(self):
        self.assertIs(self.request('/api/health')[1]['batch'], True)
        self.assertIs(web.health(True)['batch'], False)
        self.assertIs(self.request('/api/health')[1]['innovation'], True)
        self.assertIs(web.health(True)['innovation'], False)
        for path in ('/innovation.mjs', '/innovation-ui.mjs', '/batch.mjs', '/batch-ui.mjs'):
            self.assertEqual(self.request(path)[0], 200)
        self.assertEqual(self.request('/api/innovation')[0], 404)

    def test_mechanism_is_desktop_local_only(self):
        self.assertIs(self.request('/api/health')[1]['mechanism'], True)
        self.assertIs(web.health(True)['mechanism'], False)
        for path in ('/mechanism.mjs', '/mechanism-ui.mjs'):
            self.assertEqual(self.request(path)[0], 200)
        self.assertEqual(self.request('/api/mechanism')[0], 404)

    def test_original_must_belong_to_job_and_be_confirmed(self):
        key = '1234567812345678'
        row = dict(ref='T01',url='https://api.semanticscholar.org/graph/v1/patent/US1234567A1?fields=title',
                   sources=['s2pat'],title='Graph')
        self.srv.jobs.entries[key] = dict(status='done',events=[],result=dict(papers=[],patents=[row]))
        endpoint = '/api/reading/original'
        cached = '/api/reading/originals?job='+key
        payload = dict(job=key,ref='T01',confirmed=True)
        with patch('agent.reading.fetch',return_value=b'{"ucid":"US1234567A1","claims":"1. An example method."}') as fetch:
            self.assertEqual(self.request(cached),(200,[]))
            for wrong in [dict(confirmed=1),dict(job='a'*16),dict(ref='P02'),dict(url='https://example.com'),dict(model={})]:
                self.assertEqual(self.request(endpoint,{**payload,**wrong})[0],400)
            fetch.assert_not_called()
            code, doc = self.request(endpoint,payload)
            self.assertEqual(code,200)
            self.assertEqual(doc['code'],'US1234567A1')
            self.assertEqual(self.request(endpoint,payload),(200,doc))
            self.assertEqual(self.request(cached),(200,[doc]))
            self.assertEqual(fetch.call_count,1)
            self.assertNotIn('claims',row)
            self.assertEqual(self.request('/api/reading/forget',dict(job=key,ref='T01'))[0],200)
            self.assertEqual(self.request(cached),(200,[]))

    def test_an_unrelated_listener_does_not_block_launch(self):
        with patch('agent.web.same_instance', return_value=False):
            srv, port = web.locate(self.srv.server_port)
            self.addCleanup(srv.server_close)
            self.assertNotEqual(self.srv.server_port, port)
            self.assertEqual(srv.server_address[0], '127.0.0.1')

    def test_companion_has_no_desktop_authority_or_stored_key(self):
        desktop = self.srv
        with patch('agent.vault.current_user', side_effect=AssertionError('desktop vault accessed')):
            self.srv = web.make_server(0, companion=True)
        self.addCleanup(self.srv.server_close)
        self.addCleanup(self.srv.shutdown)
        threading.Thread(target=self.srv.serve_forever, args=(.02,), daemon=True).start()
        self.root = f'http://127.0.0.1:{self.srv.server_port}'
        self.assertEqual(self.srv.server_address[0], '127.0.0.1')
        self.assertFalse(web.same_instance(self.srv.server_port))
        self.assertTrue(web.same_instance(self.srv.server_port, companion=True))
        self.assertFalse(web.same_instance(desktop.server_port, companion=True))
        self.assertIs(self.request('/api/health')[1]['companion'], True)
        self.assertEqual(self.request('/api/settings')[0], 403)
        self.assertEqual(self.request('/api/reading/original',{})[0],403)
        self.assertEqual(self.request('/api/reading/originals?job='+'b'*16)[0],403)
        self.assertEqual(self.request('/api/reading/plan?job='+'b'*16)[0],403)
        for path in ('/api/settings/save', '/api/settings/clear', '/api/exit'):
            self.assertEqual(self.request(path, {})[0], 403)
        job = {'topic':'companion graph'}
        self.assertEqual(self.request('/api/jobs', job, Origin='http://other.invalid')[0], 403)
        self.assertEqual(self.request('/api/jobs', dict(job, model={'enabled':True}))[0], 403)
        with patch('agent.sources.search', return_value=[]), patch('agent.adviser.propose') as model:
            code, study = self.request('/api/jobs', job)
            self.assertEqual(code, 202)
            path = '/api/jobs/' + study['id']
            for _ in range(100):
                if self.request(path)[1]['status'] != 'running':
                    break
                time.sleep(.02)
            self.assertIn('companion graph', self.request(path + '/report')[1])
            model.assert_not_called()
        self.assertEqual(desktop.jobs.history(), [])

    def test_history_result_and_report(self):
        with patch('agent.sources.search', return_value=[]):
            code, job = self.request('/api/jobs', {'topic': 'algebraic graphs'})
            self.assertEqual(code, 202)
            path = '/api/jobs/' + job['id']
            for _ in range(100):
                state = self.request(path)[1]
                if state['status'] != 'running':
                    break
                time.sleep(.02)
            self.assertEqual(state['result']['coverage'], 'EMPTY')
            self.assertIn('algebraic graphs', self.request(path + '/report')[1])
            self.assertEqual(self.request('/api/jobs')[1][0]['id'], job['id'])

    def test_busy_and_cancel_are_not_reportable_results(self):
        started = threading.Event()
        release = threading.Event()

        def wait(*args):
            started.set()
            release.wait(3)
            return []

        with patch('agent.sources.search', side_effect=wait):
            _, job = self.request('/api/jobs', {'topic': 'vision'})
            path = '/api/jobs/' + job['id']
            self.assertTrue(started.wait(1))
            self.assertEqual(self.request('/api/jobs', {'topic': 'other'})[0], 409)
            self.assertEqual(self.request(path + '/cancel', {})[1]['status'], 'cancelled')
            release.set()
            self.assertEqual(self.request(path + '/report')[0], 409)
