import json
import unittest
from unittest.mock import patch

from agent import sources


class SourcesTests(unittest.TestCase):
    def test_github_only_and_no_credential_urls(self):
        self.assertEqual(sources.topic('https://github.com/team/project.git/')[1], 'team/project')
        self.assertEqual(sources.topic('  多模态   情感识别  '), ('多模态 情感识别', None))
        for value in ['', 'https://github.com.evil/a/b', 'https://github.com/a/b?token=123',
                      'http://localhost/x', 'https://github.com/x/..', 'file:///x', 'a' * 241]:
            with self.subTest(value=value), self.assertRaises(ValueError):
                sources.topic(value)

    def test_repo_uses_public_description_not_downloaded_code(self):
        info = dict(description='Graph neural networks', topics=['graph-learning'])
        with patch.object(sources, 'fetch', return_value=json.dumps(info).encode()):
            self.assertIn('Graph neural', sources.repo_info('team/graph')['description'])
        with patch.object(sources, 'fetch', side_effect=[OSError(), b'<meta property="og:description" content="Graph &amp; ML">']):
            self.assertEqual(sources.repo_info('team/graph')['description'], 'Graph & ML')

    def test_papers_and_patents_retain_identifiers(self):
        with patch.object(sources, 'fetch', return_value=b'{"message":{"items":[{"title":["Search"],"DOI":"10.1/abc"}]}}'):
            self.assertEqual(sources.search('crossref', 'search')[0][1], 'https://doi.org/10.1/abc')
        with patch.object(sources, 'fetch', return_value=b'{"results":{"cluster":[{"result":[{"id":"patent/US123/en","patent":{"title":"Graph"}}]}]}}'):
            self.assertEqual(sources.search('patents', 'graph')[0][1], 'https://patents.google.com/patent/US123/en')

    def test_non_results_stay_errors(self):
        with patch.object(sources, 'fetch', return_value=b'<html>blocked</html>'):
            with self.assertRaises(ValueError):
                sources.search('arxiv', 'graph')
        with self.assertRaises(ValueError):
            sources.search('shell', 'graph')

    def test_patent_supplement_rejects_non_patents(self):
        reply = {'resultList': {'result': [dict(id='WO01', source='PAT', title='A test'),
                                           dict(id='05', source='MED', title='Incorrect')]}}
        with patch.object(sources, 'fetch', return_value=json.dumps(reply).encode()):
            self.assertEqual(sources.search('epmc', 'neural network'),
                             [('A test', 'https://europepmc.org/article/PAT/WO01', '', '')])
