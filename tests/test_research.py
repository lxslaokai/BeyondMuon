import json
from threading import Event
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

from agent import reporting, research


class LiveTests(unittest.TestCase):
    def run_live(self, search, topic='graph neural networks', model=None):
        self.steps = []
        with patch('agent.sources.search', side_effect=search):
            return research.investigate(topic, model, self.steps.append, Event())

    def test_no_results_never_returns_course_records(self):
        d = self.run_live(lambda *_: [])
        self.assertEqual(d['coverage'], 'EMPTY')
        self.assertEqual(d['papers'], [])
        self.assertNotIn('Muon', str(d))
        self.assertNotIn('matrix inverse', str(d))
        self.assertNotIn('stats', d)
        self.assertNotIn('comparisons', d)

    def test_agent_keeps_query_edges_and_separates_patents(self):
        def fake(source, q):
            if source == 'epmc':
                return [('Graph network', 'https://europepmc.org/article/PAT/ABC', '2020', '')]
            if source == 's2pat':
                raise TimeoutError()
            return [('Graph network', 'https://doi.org/10.1/aa', '2018', 'Graph method')]
        d = self.run_live(fake)
        self.assertEqual((len(d['papers']), len(d['patents'])), (1, 1))
        self.assertEqual(d['coverage'], 'INCOMPLETE')
        self.assertGreaterEqual(len(d['papers'][0]['sources']), 2)
        self.assertGreaterEqual(len(self.steps), 5)
        self.assertEqual(d['papers'][0]['snippet'], 'Graph method')
        for idea in d['ideas']:
            self.assertIn(idea['query'], [t['query'] for t in d['trace']])
            self.assertTrue(idea['hits'])
            self.assertEqual(idea.get('review'), dict(papers=1, patents=1, failures=1))
            self.assertEqual(len(idea['hits']), 3)

    def patent_case(self, failures, fallback=True, stop=None):
        ideas = [dict(title=q, query=q, risk='prior art', test='compare')
                 for q in ('graph pooling', 'graph pruning', 'graph sampling')]
        calls = []

        def search(source, q):
            calls.append((source, q))
            if source == 'crossref':
                return [('Graph', 'https://doi.org/10.1/abc', '2020', '')]
            if source == 's2pat':
                if q == 'graph sampling' and failures:
                    raise failures.pop(0)
                return [('Graph', 'https://api.semanticscholar.org/graph/v1/patent/US123456A1', '2022', '')]
            if source == 'epmc' and isinstance(fallback, Exception):
                raise fallback
            if source == 'epmc' and fallback:
                return [('Graph', 'https://europepmc.org/article/PAT/US123456A1', '2022', ''),
                        ('Graph', 'https://europepmc.org/article/PAT/WO123456A1', '2023', '')]
            return []

        with patch('agent.adviser.propose', return_value=ideas) as model, patch('agent.sources.search', side_effect=search):
            result = research.investigate('graph', object(), lambda _: None, stop or Event())
        model.assert_called_once()
        self.assertEqual(calls.count(('s2pat', 'graph pooling')), 1)
        self.assertEqual(calls.count(('s2pat', 'graph pruning')), 1)
        return result, calls

    def test_r8_once_recovered_keeps_initial_error_no_duplicate_records(self):
        d, calls = self.patent_case([HTTPError('', 500, 'private upstream body', {}, None)])
        self.assertEqual(calls[-2:], [('s2pat', 'graph sampling')]*2)
        self.assertEqual((len(d['trace']), d['failures'], d['coverage']), (8, 0, 'REVIEW'))
        self.assertEqual(d['patents'][0]['hits'], ['R4', 'R6', 'R8'])
        self.assertIn('HTTP 500', d['trace'][-1]['firstError'])
        self.assertIn('HTTP 500', reporting.markdown(d))
        self.assertNotIn('private upstream body', str(d))

    def test_failed_third_idea_gets_own_fallback_despite_prior_success(self):
        d, calls = self.patent_case([HTTPError('', 500, '', {}, None) for _ in range(2)])
        self.assertEqual(calls[-3:], [('s2pat', 'graph sampling')]*2 + [('epmc', 'graph sampling')])
        self.assertEqual((d['coverage'], d['failures']), ('INCOMPLETE', 1))
        self.assertEqual(d['trace'][7]['fallback'], 'R9')
        self.assertEqual(d['ideas'][2]['hits'], ['R7', 'R8', 'R9'])
        self.assertEqual(d['ideas'][2]['review'], dict(papers=1, patents=2, failures=1))
        self.assertEqual(len(d['patents']), 2)
        self.assertIn('R8', d['trace'][8]['reason'])
        self.assertIn('R9', reporting.markdown(d))
        self.assertIn('专利 2 条（部分来源）', reporting.markdown(d))

    def test_both_sources_failing_is_not_a_negative_search_result(self):
        d, calls = self.patent_case([HTTPError('', 429, '', {}, None)], fallback=TimeoutError())
        self.assertEqual(d['ideas'][2]['review']['failures'], 2)
        self.assertEqual(len(d['patents']), 1)
        self.assertIn('专利未查成', reporting.markdown(d))

    def test_throttled_or_invalid_does_not_repeat_or_invent_a_hit(self):
        for code, headers in [(429, {}), (403, {}), (503, {'Retry-After':'30'})]:
            with self.subTest(code=code):
                d, calls = self.patent_case([HTTPError('', code, '', headers, None)], fallback=False)
                self.assertEqual(calls.count(('s2pat', 'graph sampling')), 1)
                self.assertEqual(calls[-1], ('epmc', 'graph sampling'))
                self.assertEqual(d['ideas'][2]['review'], dict(papers=1, patents=0, failures=1))
                self.assertIsNone(d['trace'][-1]['error'])
                self.assertIn('专利 0 条（部分来源）', reporting.markdown(d))

    def test_can_cancel_before_retry(self):
        stop = Event()
        with patch.object(stop, 'wait', return_value=True) as wait, self.assertRaises(InterruptedError):
            self.patent_case([HTTPError('', 502, '', {}, None)], stop=stop)
        wait.assert_called_once()

    def test_no_remote_error_content_in_fallback(self):
        with patch('agent.adviser.propose', side_effect=ValueError('KEY:NEVER_ECHO')):
            d = self.run_live(lambda *_: [], model=object())
        self.assertIn('规则', d['origin'])
        self.assertNotIn('NEVER_ECHO', json.dumps(d))

    def test_repo_topics_and_model_queries_drive_followups(self):
        info = dict(description='Official code for Graph neural network', via='GitHub API', name='u/graph')
        ideas = [dict(title='边剪枝', risk='先例', test='对比稀疏率', query='graph pruning')]
        with patch('agent.sources.repo_info', return_value=info), patch('agent.adviser.propose', return_value=ideas):
            d = self.run_live(lambda *_: [], 'https://github.com/u/graph', model=object())
        self.assertIn('Graph neural', d['keywords'])
        self.assertIn('graph pruning', [t['query'] for t in d['trace'] if t['source'] == 's2pat'])

    def test_live_patent_route_preserves_ids_and_never_requires_google(self):
        def search(source, query):
            if source=='s2pat':
                return [('Shared', 'https://api.semanticscholar.org/graph/v1/patent/'+code,'2024','Graph')
                        for code in ('US123456A1','US123456B1')]
            return []
        result=self.run_live(search)
        self.assertEqual(len(result['patents']),2)
        self.assertFalse(result['papers'])
        self.assertEqual(result['ideas'][0]['review']['patents'],2)
        self.assertNotIn('patents',[t['source'] for t in result['trace']])

    def test_stop_before_network(self):
        stop = Event()
        stop.set()
        with patch('agent.sources.search', side_effect=AssertionError('no calls after stop')):
            with self.assertRaises(InterruptedError):
                research.investigate('test', None, lambda _: None, stop)


class ReplayTests(unittest.TestCase):
    @patch('socket.create_connection', side_effect=AssertionError('offline'))
    def test_replay_is_self_contained_public_demo(self, unused):
        d = research.replay()
        self.assertEqual((d['mode'], d['coverage'], d['raw'], len(d['papers']), d['failures']),
                         ('demo', 'DEMO', 2, 2, 0))
        self.assertEqual(d['patents'], [])
        self.assertEqual(d['winner'], 'Candidate')
        self.assertEqual(d['stats']['Candidate']['test'], 1.012)
        self.assertEqual(len(d['ideas']), 2)
        self.assertEqual(d['manual'], [])
        self.assertEqual(d['keywords'], 'public research agent demo')

    def test_margin_changes_demo_selection_only(self):
        wide = research.replay(.12)
        self.assertEqual(wide['winner'], 'Short')
        self.assertTrue(research.replay()['stats']['Candidate']['accept'])
        self.assertEqual(wide['stats']['Candidate']['ms'], 8.0)
        for invalid in (-.1, 1.1, float('nan')):
            with self.assertRaises(ValueError):
                research.replay(invalid)
