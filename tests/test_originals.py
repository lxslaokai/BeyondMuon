import unittest
from unittest.mock import patch
from urllib.error import HTTPError

from agent import reading, web
from tests.test_reading import sample_pdf


class OriginalTests(unittest.TestCase):
    def test_pdf_body_ranges_skip_abstract_and_bibliography_not_appendix(self):
        from agent.pdf_extract import index_pages
        pages = ['Title 😀\nAbstract\nA misleading hit.\n1 Introduction\nActual text.\nReferences\nnot evidence',
                 'A cited work.\nAppendix\nReal evidence.']
        first,second = index_pages(pages,2)['textPages']
        self.assertIn('bodyRanges',first)
        def body(p):
            return [p['text'].encode('utf-16-le')[a*2:b*2].decode('utf-16-le') for a,b in p['bodyRanges']]
        self.assertEqual(body(first),['1 Introduction Actual text.'])
        self.assertEqual(body(second),['Appendix Real evidence.'])
        self.assertIn('misleading',first['text'])
        self.assertEqual(index_pages(['Abstract\nOnly a summary.'],1)['textPages'][0]['bodyRanges'],[])

    def setUp(self):
        self.jobs = web.Jobs()
        self.key = 'a'*16
        self.row = dict(ref='P01',url='https://arxiv.org/abs/2401.12345v2',sources=['arxiv'],
                        title='Evidence from a local document',snippet='do not copy my abstract')
        self.jobs.entries[self.key] = dict(events=[],status='done',result=dict(papers=[self.row],patents=[]))

    def read(self, raw=None):
        self.assertTrue(hasattr(self.jobs,'original'), 'missing job source resolver')
        return self.jobs.original(self.key, 'P01', raw)

    def test_local_pdf_is_separate_from_both_job_and_shelf(self):
        with patch('agent.reading.fetch',side_effect=AssertionError):
            doc = self.read(sample_pdf())
        self.assertEqual(doc['kind'],'pdf')
        self.assertIn('题名',doc['identity'])
        self.assertIn('版本未核',doc['identity'])
        self.assertEqual(doc['paper']['textPages'][0]['page'],1)
        self.assertNotIn('snippet',doc['paper'])
        self.assertFalse(self.jobs.reading.snapshots)
        self.assertNotIn('paper',self.row)
        with self.assertRaisesRegex(reading.Problem,'移除'):
            self.read(sample_pdf())

    def test_version_mismatch_overrides_exact_title(self):
        paper = dict(textPages=[dict(page=1,text=self.row['title']+' arXiv:2401.12345v1')])
        with patch.object(reading.Shelf,'pdf',return_value=dict(papers=[paper])):
            with self.assertRaisesRegex(reading.Problem,'不一致'):
                self.read(b'%PDF-')
        self.assertEqual(self.jobs.originals(self.key),[])

    def test_wrong_title_does_not_get_attached(self):
        self.row['title']='A very different study'
        with self.assertRaisesRegex(reading.Problem,'首页'):
            self.read(sample_pdf())

    def test_doi_body_does_not_include_abstract_or_relay_a_local_query(self):
        self.row.update(url='https://doi.org/10.1234/test',sources=['crossref'])
        with patch('agent.reading.enrich',return_value=dict(pmcid='PMC23',parts=[dict(label='正文第 2 段',text='body')])) as get:
            doc = self.read()
            get.assert_called_once_with(dict(doi='10.1234/test',parts=[]))
        self.assertEqual(doc['kind'],'excerpt')
        self.assertNotIn('abstract',str(doc))

    def test_unrecognized_target_never_makes_a_request(self):
        for link in ['https://arxiv.org.evil.invalid/abs/2401.12345','https://arxiv.org/abs/2401.12345?x=1',
                     'https://arxiv.org/abs/../data','https://doi.org/10.1234/a?key=2']:
            self.row.update(url=link)
            with self.assertRaisesRegex(reading.Problem,'编号'):
                self.read()

    def test_versioned_fetch_has_no_redirect_or_secret_and_no_failed_cache(self):
        with patch('agent.originals.build_opener') as opener:
            req = opener.return_value.open
            req.side_effect = HTTPError('',503,'private details',{},None)
            with self.assertRaisesRegex(reading.Problem,'503') as err:
                self.read()
            self.assertNotIn('private details',str(err.exception))
            self.assertEqual(self.jobs.originals(self.key),[])
            self.assertEqual(req.call_args.args[0].full_url,'https://arxiv.org/pdf/2401.12345v2')
            self.assertIsNone(req.call_args.args[0].get_header('Authorization'))
            self.assertIs(opener.call_args.args[0],reading.adviser._NoRedirect)
            req.side_effect = None
            req.return_value.__enter__.return_value.read.return_value=b'<html>not a PDF</html>'
            with self.assertRaisesRegex(reading.Problem,'PDF'):
                self.read()
