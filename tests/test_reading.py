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

    def test_demo_is_self_contained(self):
        from agent import reading
        with patch('pathlib.Path.read_text', side_effect=AssertionError('external file')):
            demo = reading.examples()
        self.assertEqual(len(demo), 2)
        for paper in demo:
            self.assertEqual(paper['venue'], 'public demo')
            self.assertTrue(paper['parts'][0]['text'])

    def test_sections_are_not_just_four_intro_paragraphs(self):
        from agent import reading
        abstract = dict(label='摘要',text='An abstract already attached to this source.')
        paper = dict(doi='10.1234/test',parts=[abstract])
        lookup = b'{"resultList":{"result":[{"doi":"10.1234/test","pmcid":"PMC1234","isOpenAccess":"Y"}]}}'
        body = '<sec><title>Introduction</title>'+('<p>Long background paragraph with a generic starting point.</p>'*5)+'</sec>'
        for section in ['Methods', 'Results', 'Ablation study', 'Limitations']:
            body += f'<sec><title>{section}</title><p>Detail for {section} with enough words to qualify as a paragraph.</p></sec>'
        xml = ('<article><front><article-meta><article-id pub-id-type="doi">10.1234/test</article-id>'
               '</article-meta></front><body>'+body+'</body></article>').encode()
        with patch.object(reading,'fetch',side_effect=[lookup,xml]):
            parts = reading.enrich(paper)['parts']
        self.assertEqual(len(parts),5)
        self.assertEqual(paper['parts'],[abstract])
        self.assertEqual([p['label'] for p in parts[1:]],
                         ['正文第 6 段 · Methods','正文第 7 段 · Results','正文第 8 段 · Ablation study','正文第 9 段 · Limitations'])

    def test_pdf_section_boundary_and_coverage(self):
        from agent.pdf_extract import index_pages
        pages = ['Abstract\nA short overview.\n1 Introduction\nBackground here.',
                 '2 Methods\nWe propose a model.\n2.1 Datasets\nWe use a public corpus.',
                 '3 Evaluation metrics\nF1 was 0.85.\n4 Ablation studies\nWe remove the encoder.',
                 '5 Limitations\nOnly a single site.\nReferences\nA reference.']
        result = index_pages(iter(pages),len(pages))
        by_label = {x['label']:x['text'] for x in result['parts']}
        self.assertIn('第 2 页 · Datasets',by_label)
        self.assertNotIn('public corpus',by_label['第 2 页 · Methods'])
        self.assertNotIn('remove the encoder',by_label['第 3 页 · Evaluation metrics'])
        self.assertNotIn('A reference',by_label['第 4 页 · Limitations'])
        self.assertIn('A reference',result['textPages'][-1]['text'])

    def test_section_priority_keeps_diagnostic_material(self):
        from agent.pdf_extract import index_pages
        headings = ['Abstract','Introduction','Methods','Approach','Experiments','Results',
                    'Ablation studies','Limitations','Discussion','Conclusions','References']
        result = index_pages([h+'\nThe original passage for '+h for h in headings],len(headings))
        self.assertLessEqual(len(result['parts']),10)
        self.assertTrue(any('Ablation studies' in x['label'] for x in result['parts']))
        self.assertFalse(any('References' in x['text'] for x in result['parts']))

    def test_keep_bibliography_searchable_not_evidence_and_resume_at_appendix(self):
        from agent.pdf_extract import index_pages
        result=index_pages(['methods. Given two example matrices, we compute the score.\n6. Conclusion and Limitations\nWe report results.\nReferences\nA. Author et al.',
                            'D. P., Lee, Y. and others. A cited dataset.',
                            'Page header\nA. Derivation of the matrix update\nWe test each update in isolation.'],3)
        first,refs,appendix=result['textPages']
        self.assertNotIn('methods', first['headings'])
        self.assertIn('Conclusion and Limitations',first['headings'])
        self.assertIn('A cited dataset',refs['text'])
        self.assertEqual(refs['analysisRanges'],[])
        self.assertIn('A. Derivation',str(appendix['headings']))
        self.assertTrue(any('in isolation' in x['text'] for x in result['parts']))
        self.assertNotIn('Author et al.',str(result['parts']))
        self.assertNotIn('cited dataset',str(result['parts']))

    def test_late_page_and_local_text_not_sent(self):
        from agent import pdf_extract, reading
        from types import SimpleNamespace
        pages = [f'Background notes on page {i} about statistical evaluation.' for i in range(1,41)]
        pages[29]='5 Results\nAn independent comparison on a held-out sample.'
        pages[38]='6 Limitations\nOnly two sensors were available.'
        pages[39]='7 Conclusion\nCalibration is required before deployment.'
        parsed = pdf_extract.index_pages(iter(pages),40)
        self.assertEqual(len(parsed['textPages']),40)
        self.assertTrue(any('Only two sensors' in x['text'] for x in parsed['parts']))
        self.assertTrue(any('第 40 页' in x['label'] for x in parsed['parts']))
        self.assertLessEqual(len(parsed['parts']),10)
        parsed.update(title='trial')
        parsed['textPages'][1]['text']='PRIVATE_LOCAL_ONLY'
        response = {k:dict(text='Evidence',refs=['1.1']) for k in reading.SECTIONS}
        with patch.object(reading,'completion',return_value=response) as provider:
            reading.analyze(dict(query='trial',papers=[parsed]),SimpleNamespace(key=''),'')
            self.assertNotIn('PRIVATE_LOCAL_ONLY',str(provider.call_args))

    def test_text_budget_discloses_clipping(self):
        from agent import pdf_extract
        result = pdf_extract.index_pages(iter(['x'*30000,'','results from a late page']),3)
        self.assertTrue(result['clipped'])
        self.assertEqual(result['scanned'],3)
        self.assertEqual([row['page'] for row in result['textPages']],[1,3])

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

    def test_semantic_evidence_bound_to_distinct_immutable_sources(self):
        from agent import reading
        from types import SimpleNamespace
        papers = [dict(title='A',parts=[dict(label='方法',text='We rescale each vector before fusion.'),
                                       dict(label='实验',text='Only the training set was used.')]),
                  dict(title='B',parts=[dict(label='方法',text='Vectors are normalized after fusion.')])]
        study = dict(query='fusion',papers=papers,claims=['not sent'],note='private')
        base = {k:dict(text='合成试验',refs=['1.1','2.1']) for k in reading.SECTIONS}
        row = dict(relation='conditional',text='操作时点不同。',refs=['1.1','2.1'],
                   quotes=['rescale each vector before fusion','normalized after fusion'])
        model = SimpleNamespace(key='not-a-real-key')
        with patch.object(reading,'completion',return_value=dict(base,contrasts=[dict(row,extra='ignored')])) as provider:
            report=reading.analyze(study,model,'')
            self.assertEqual(report.get('contrasts'),[row])
            self.assertEqual(set(provider.call_args.args[1]),{'evidence','topic'})
            provider.return_value=dict(text='进一步核对时点',refs=['1.1'])
            follow=reading.analyze(dict(study,report=report),model,'复查')
            self.assertEqual(follow['contrasts'],[row])
            self.assertNotIn('contrasts',provider.call_args.args[1]['report'])

    def test_semantic_bad_pairs_fail_closed(self):
        from agent import reading
        from types import SimpleNamespace
        study = dict(query='timing',papers=[dict(title=str(i),parts=[dict(label='A',text='Before aggregation'),
                                                              dict(label='B',text='After aggregation')]) for i in (1,2)])
        base = {k:dict(text='试验',refs=['1.1','2.2']) for k in reading.SECTIONS}
        pair = dict(text='顺序改变',refs=['1.1','2.2'],relation='partial',quotes=['Before aggregation','After aggregation'])
        for bad in (None,{},[pair]*4,[dict(pair,refs=['1.1','1.2'])],[dict(pair,relation='novel')],
                    [dict(pair,quotes=pair['quotes'][::-1])],[dict(pair,quotes=['Before aggregation','After'])],
                    [dict(pair,quotes=['Before aggregation',42])],[dict(pair,quotes=['Before aggregation','After aggregation!'])]):
            with self.subTest(bad=bad),patch.object(reading,'completion',return_value=dict(base,contrasts=bad)):
                with self.assertRaises(reading.Problem):
                    reading.analyze(study,SimpleNamespace(key=''),'')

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
