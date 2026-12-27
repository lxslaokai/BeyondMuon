from copy import deepcopy
import unittest
from unittest.mock import patch

from agent import reporting, research


def record(title, tag='R3', snippet=''):
    return dict(title=title, year='2024', snippet=snippet, url='https://doi.org/10.1234/a',
                hits=[tag],sources=['crossref'])


def report(rows, query='graph pruning pooling', errors=()):
    trace = [dict(id=tag, source=source, query=query, reason='test', count=0,
                  error='HTTP 500' if tag in errors else None)
             for tag,source in [('R1','crossref'),('R3','crossref'),('R4','s2pat')]]
    return dict(mode='live',topic='graph',keywords='graph',trace=trace,papers=rows,patents=[],
                utc='2026-12-18', origin='test',raw=len(rows),manual=[],references=[],events=[],
                failures=len(errors),coverage='INCOMPLETE' if errors else 'REVIEW',summary='original',
                ideas=[dict(title='test',risk='risk',test='test',query=query,hits=['R3','R4'])])


class Screening(unittest.TestCase):
    def screen(self, *args, **kwargs):
        return research.review_live(report(*args,**kwargs))['ideas'][0]['screen']

    def test_single_record_vs_split_across_records(self):
        a = self.screen([record('Graph pruning',snippet='We also use pooling.')])
        self.assertEqual(a['state'],'together')
        self.assertEqual(a['joint'],['P01'])
        self.assertEqual(a['features'][1]['direct'], ['P01'])
        b = self.screen([record('Graph pruning'), record('Graph pooling')])
        self.assertEqual(b['state'],'split')
        self.assertEqual(b['joint'],[])
        self.assertNotEqual(b['features'][0]['direct'],b['features'][1]['direct'])

    def test_other_queries_and_neighboring_fields_never_complete_a_claim(self):
        a = self.screen([record('Graph pruning'), record('Graph pooling','R1'),
                         record('Graph pooling','R7'),record('Food pooling and pruning')])
        self.assertEqual(a['state'],'partial')
        self.assertEqual(a['missing'],['pooling'])
        self.assertEqual(a['features'][1]['direct'],[])
        self.assertEqual(len(a['features'][1]['background']),1)

    def test_negation_and_phrase_boundaries(self):
        a = self.screen([record('Graph pruning without early exit'), record('Graph early noise exit')],
                        'graph pruning early-exit')
        self.assertEqual(a['state'],'partial')
        self.assertEqual(a['missing'],['early exit'])
        self.assertEqual(len(a['features'][1]['caution']),1)

    def test_failures_do_not_mean_zero_and_remain_visible_on_partial_success(self):
        self.assertEqual(self.screen([],errors=['R3','R4'])['state'],'unavailable')
        self.assertEqual(self.screen([])['state'],'absent')
        self.assertEqual(self.screen([],query='graph')['state'],'unspecified')
        a = self.screen([record('Graph pruning and pooling')], errors=['R4'])
        self.assertEqual(a['state'],'together')
        self.assertEqual(a['failed'],['R4'])
        self.assertIn('R4',a['next'])

    def test_local_recheck_preserves_input_trace_and_exports_clickable_evidence(self):
        original = report([record('Graph pruning <img>'), record('Graph pooling','R1')],errors=['R4'])
        copy = deepcopy(original)
        with patch('socket.create_connection',side_effect=AssertionError), patch('agent.adviser.propose',side_effect=AssertionError):
            d = research.review_live(original)
        self.assertEqual(original,copy)
        self.assertEqual(d['trace'],copy['trace'])
        self.assertEqual(d['ideas'][0]['review'],dict(papers=1,patents=0,failures=1))
        self.assertEqual(research.review_live(d), d)
        doc = reporting.markdown(d)
        for token in ['优先复核','技术词复核','主题参照','待核对：pooling','专利未查成','P01','R4','https://doi.org/10.1234/a']:
            self.assertIn(token,doc)
        self.assertNotIn('<img>',doc)
