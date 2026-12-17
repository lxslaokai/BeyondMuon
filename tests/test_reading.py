import json
import unittest
from unittest.mock import patch
from tests.test_web import WebTests as _WebTests


def sample_pdf():
    chunks = [b'%PDF-1.4\n']
    offsets = []
    text = b'BT /F1 14 Tf 30 120 Td (Evidence from a local document.) Tj ET'
    objects = [b'<< /Type /Catalog /Pages 2 0 R >>', b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
               b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
               b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
               b'<< /Length %d >>\nstream\n' % len(text) + text + b'\nendstream']
    for i, obj in enumerate(objects, 1):
        offsets.append(sum(map(len, chunks)))
        chunks.append(b'%d 0 obj\n' % i + obj + b'\nendobj\n')
    start = sum(map(len, chunks))
    return (b''.join(chunks) + b'xref\n0 6\n0000000000 65535 f \n' +
            b''.join(b'%010d 00000 n \n' % n for n in offsets) +
            b'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n' % start)


class ReadingTests(unittest.TestCase):
    setUp = _WebTests.setUp
    request = _WebTests.request
    url = '/api/reading/'

    def test_pdf_round_trip_and_isolation(self):
        from http.client import HTTPConnection
        def send(pdf, origin):
            conn = HTTPConnection('127.0.0.1', self.srv.server_port, timeout=15)
            conn.request('POST', self.url+'pdf', pdf, {'Origin': origin, 'Content-Type': 'application/pdf'})
            res = conn.getresponse()
            value = res.status, json.loads(res.read())
            conn.close()
            return value
        self.assertEqual(send(sample_pdf(), 'https://evil.invalid')[0], 403)
        status, data = send(sample_pdf(), self.root)
        self.assertEqual(status, 200, data)
        self.assertEqual(data['papers'][0]['parts'], [{'label':'第 1 页','text':'Evidence from a local document.'}])
        self.assertEqual(send(b'%PDF-1.4 corrupted', self.root)[0], 400)
        self.assertEqual(self.request('/api/jobs')[1], [])
        self.srv.jobs.settings = None
        self.assertEqual(send(sample_pdf(), self.root)[0], 403)
        self.assertEqual(self.request(self.url+'report', {})[0], 403)

    def test_abstract_doi_and_open_body(self):
        from agent import reading
        p = {'DOI':'10.1234/test', 'title':['<b>Title</b>'], 'abstract':'<jats:p>A &amp; B in a trial.</jats:p>'}
        rows = [p, p, {**p, 'abstract':None, 'DOI':'10.4567/b'}]
        with patch.object(reading, 'fetch', return_value=json.dumps({'message':{'items':rows}}).encode()):
            code, data = self.request(self.url+'search', {'query':'trial'})
        self.assertEqual(code, 200)
        a, b = data['papers']
        self.assertEqual(a['parts'][0]['text'], 'A & B in a trial.')
        self.assertEqual(b['parts'], [])
        lookup = b'{"resultList":{"result":[{"doi":"10.1234/test","pmcid":"PMC1234","isOpenAccess":"Y"}]}}'
        xml = b'<article><front><article-meta><article-id pub-id-type="doi">10.1234/test</article-id></article-meta></front><body><sec><p>Reported results from <b>this trial</b> in the paper body.</p></sec></body></article>'
        payload = {'snapshot':data['snapshot'], 'paper':1}
        for wrong in (xml.replace(b'1234/test',b'1234/fake'), b'<!DOCTYPE article [<!ENTITY x "xx">]>'+xml):
            with patch.object(reading, 'fetch', side_effect=[lookup,wrong]):
                self.assertEqual(self.request(self.url+'open', payload)[0], 400)
        with patch.object(reading, 'fetch', side_effect=[lookup,xml]) as get:
            code, body = self.request(self.url+'open', payload)
            self.assertTrue(get.call_args.args[0].endswith('/PMC1234/fullTextXML'))
        self.assertEqual(code, 200)
        self.assertIn('this trial',body['papers'][0]['parts'][1]['text'])
        self.assertEqual(body['papers'][0]['pmcid'], 'PMC1234')

    def test_validated_context_excludes_private_fields(self):
        from agent import reading
        code, data = self.request(self.url+'example', {})
        self.assertEqual(code, 200)
        request = dict(snapshot=data['snapshot'], model={'enabled':True,'endpoint':'http://localhost:9900/test','name':'mock'}, note='PRIVATE')
        result = {k:{'text':'依据片段提出待检验的解释。','refs':['1.1','2.1']} for k in ['comparison','limitations','hypothesis','test']}
        with patch.object(reading,'completion',return_value=result) as model:
            self.assertEqual(self.request(self.url+'report',request)[0],400)
            model.assert_not_called()
            request['confirmed'] = True
            for invalid in (['1.1'],['1.1','5.5'],['1.1','1.1'],['1.1',False]):
                model.return_value = {**result, 'comparison':{'text':'test','refs':invalid}}
                self.assertEqual(self.request(self.url+'report',request)[0],400)
            model.return_value = result
            code, response = self.request(self.url+'report',request)
            self.assertEqual(code,200,response)
            self.assertNotIn('PRIVATE',str(model.call_args))
            model.return_value = {'text':'核对比较基线。','refs':['2.1']}
            for q in ('比较基线是什么？','需要如何验证？'):
                request.update(snapshot=response['snapshot'],question=q)
                code,response=self.request(self.url+'ask',request)
                self.assertEqual(code,200,response)
            self.assertIn('比较基线是什么？',str(model.call_args))
            self.assertEqual(len(response['report']['turns']),2)
            self.assertEqual(self.request(self.url+'ask',dict(request,snapshot='wrong'))[0],400)


del _WebTests
