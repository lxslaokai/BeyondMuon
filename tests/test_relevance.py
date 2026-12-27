import json
import unittest
from threading import Event
from unittest.mock import patch

from agent import catalog, research


TITLE = 'Delving into Muon and Beyond: Deep Analysis and Extensions'


def hit(title, snippet='', tag='R1', key='a'):
    return dict(title=title, snippet=snippet, url='https://doi.org/10.1234/'+key,
                year='2025', hits=[tag], source='crossref')


class RelevanceTests(unittest.TestCase):
    def test_original_title_and_same_domain_beat_titles_with_boilerplate(self):
        rows = [hit('Delving Deep into Art'), hit('Muon tomography', 'cosmic ray detector', key='b'),
                hit('Blockwise Muon optimizer', key='c'), hit(TITLE, 'Muon optimizer for training', key='d')]
        ranked = research._rank(rows, research._terms(TITLE))
        self.assertEqual([r['title'] for r in ranked[:2]], [TITLE, 'Blockwise Muon optimizer'])
        self.assertEqual(len(ranked), 4)
        by_title = {r['title']:r['relevance'] for r in ranked}
        self.assertEqual(by_title['Muon tomography']['level'], 'weak')
        self.assertIn('物理', by_title['Muon tomography']['reason'])
        self.assertNotIn(by_title['Delving Deep into Art']['level'], ['priority','possible'])

    def test_only_whole_terms_and_abstract_evidence_count(self):
        rows = [hit('A photograph of a network'), hit('Node sampling', 'Graph neural networks', key='b')]
        both, other = research._rank(rows, ['graph','neural','networks'])
        self.assertEqual(both['title'], 'Node sampling')
        self.assertEqual(both['relevance']['level'], 'priority')
        self.assertIn('graph', both['relevance']['abstract'])
        self.assertNotIn('graph', other['features'])

    def test_merged_record_keeps_longest_snippet_and_its_origin(self):
        a = hit('Same name', 'test')
        b = dict(hit('Same name', 'Graph neural network', 'R2', 'b'), source='arxiv')
        row, = research._rank([a,b], ['graph','neural','network'])
        self.assertEqual(row['hits'], ['R1','R2'])
        self.assertEqual(row['snippet'], b['snippet'])
        self.assertEqual(row['snippetUrl'], b['url'])

    def test_physics_is_not_suppressed_for_a_physics_topic(self):
        ranked = research._rank([hit('Muon optimizer'),hit('Muon tomography with cosmic rays',key='b')],
                                ['muon','tomography'])
        self.assertEqual(ranked[0]['relevance']['level'], 'priority')
        self.assertIn('tomography',ranked[0]['title'])

    def test_adjacent_technique_beats_homonym_but_is_not_a_topic_match(self):
        def search(source, q):
            if source!='s2pat':
                return []
            return [(t, 'https://api.semanticscholar.org/graph/v1/patent/US12345'+str(i)+'A1', '2025','')
                    for i,t in enumerate(['Nuclear material revealing using muon detection',
                                         'Updating singular value decomposition of a transfer matrix'])]
        ideas = [dict(title='test', risk='test', test='test',query='Muon optimizer singular value spectrum')]
        with patch('agent.sources.search',side_effect=search), patch('agent.adviser.propose',return_value=ideas):
            result = research.investigate('Muon optimizer', object(), lambda _:None, Event())
        other, particle = result['patents']
        self.assertIn('singular value', other['title'])
        self.assertEqual(other['relevance']['level'], 'possible')
        self.assertFalse(other['relevance']['anchored'])
        self.assertEqual(particle['relevance']['level'], 'weak')

    def test_catalog_orders_by_context_unless_recent_requested(self):
        def fetch(url):
            if 'crossref' not in url:
                raise TimeoutError()
            records = [('Muon decay parameters', 'Muon beams at a collider', 2025),
                       ('Stable training', 'Muon optimizer and Newton–Schulz updates', 2024)]
            return json.dumps({'message':{'items':[
                dict(title=[t], abstract=s, DOI='10.1234/'+str(y), published={'date-parts':[[y]]})
                for t,s,y in records]}}).encode()
        def scan(recent):
            return catalog.scan('Muon 优化器','Newton-Schulz',recent=recent,fetch=fetch)['rows']
        best, other = scan(False)
        self.assertEqual(best['relevance']['level'],'priority')
        self.assertEqual(best['matches'], ['newton','schulz'])
        self.assertEqual(other['relevance']['level'],'weak')
        self.assertEqual(scan(True)[0]['title'],other['title'])

    def test_only_one_of_two_mechanism_terms_is_not_a_priority_match(self):
        from tests.test_catalog import fake
        rows = catalog.scan('graph networks','node sampling',fetch=fake)['rows']
        partial = next(r for r in rows if r['title']=='Graph sampling')
        self.assertEqual(partial['relevance']['level'],'possible')
        self.assertEqual(partial['matches'],['sampling'])

    def test_model_input_omits_off_topic_records_but_report_keeps_them(self):
        def search(source, query):
            if source!='crossref':
                return []
            return [(TITLE, 'https://doi.org/10.1234/a', '2025','Muon optimizer'),
                    ('Muon tomography', 'https://doi.org/10.1234/b', '2025',''),
                    ('Delving Deep', 'https://doi.org/10.1234/c', '2025','')]
        with patch('agent.sources.search',side_effect=search), patch('agent.adviser.propose',return_value=[]) as m:
            result = research.investigate(TITLE, object(), lambda _:None, Event())
        self.assertEqual([r['title'] for r in m.call_args.args[2]], [TITLE])
        self.assertEqual(len(result['papers']), 3)
