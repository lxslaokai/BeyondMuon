import json
from threading import Event
import unittest
from unittest.mock import patch

from agent import research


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
            if source == 'patents':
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
            self.assertEqual(idea.get('review'), dict(papers=1, patents=0, failures=1))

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
        self.assertIn('graph pruning', [t['query'] for t in d['trace'] if t['source'] == 'patents'])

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
