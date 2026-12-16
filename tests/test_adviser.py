import json
import os
from http.server import BaseHTTPRequestHandler, HTTPServer
import threading
import unittest
from unittest.mock import patch

from agent import adviser


class AdviserTests(unittest.TestCase):
    def test_no_silent_model_enablement_or_endpoint_key_reuse(self):
        with patch.dict(os.environ, {'SCOUT_KEY': 'private-value', 'SCOUT_ENDPOINT': 'https://model.test/v1/chat/completions'}):
            self.assertIsNone(adviser.configure({}))
            self.assertNotIn('private-value', str(adviser.defaults()))
            with self.assertRaises(ValueError):
                adviser.configure(dict(enabled=True, endpoint='https://other.test/chat/completions'))
            self.assertNotIn('private-value', repr(adviser.configure(dict(enabled=True))))

    def test_reject_unsafe_model_targets(self):
        for endpoint in ['http://example.org/v1', 'file:///tmp', 'https://a:b@evil.com',
                         'https://a.example/?key=secret', 'http://localhost.evil.test/']:
            with self.assertRaises(ValueError):
                adviser.configure(dict(enabled=True, key='sample', endpoint=endpoint))

    def test_local_http_round_trip_and_rejection_of_non_search_output(self):
        item = dict(title='邻居采样', risk='已有类似的采样策略', test='保持数据划分不变，比较两种采样', query='graph sampling')
        response = {'ideas': [item, dict(item, title='边剪枝', query='graph pruning')]}
        calls = []

        class MockModel(BaseHTTPRequestHandler):
            def do_POST(self):
                calls.append(json.loads(self.rfile.read(int(self.headers['Content-Length']))))
                self.send_response(200)
                self.end_headers()
                self.wfile.write(json.dumps({'choices': [{'message': {'content': json.dumps(response)}}]}).encode())

            def log_message(self, *args):
                pass

        with HTTPServer(('127.0.0.1', 0), MockModel) as srv:
            t = threading.Thread(target=srv.serve_forever, args=(.02,), daemon=True)
            t.start()
            try:
                model = adviser.configure(dict(enabled=True, endpoint=f'http://127.0.0.1:{srv.server_port}/chat/completions',
                                               name='demo-local', key='test-only-123'))
                self.assertEqual(adviser.propose(model, '图网络', [dict(title='Graph')])[0], item)
                self.assertNotIn('test-only-123', str(calls))
                self.assertEqual(calls[0]['model'], 'demo-local')
                response['ideas'][0]['query'] = 'https://evil.example'
                with self.assertRaises(ValueError):
                    adviser.propose(model, '图网络', [])
                response['ideas'][0]['query'] = 'graph test-only-123'
                with self.assertRaises(ValueError):
                    adviser.propose(model, '图网络', [])
            finally:
                # Stop the selector before HTTPServer.__exit__ closes its socket on Windows.
                srv.shutdown()
                t.join(2)
                self.assertFalse(t.is_alive())
