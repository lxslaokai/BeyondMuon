import unittest
from unittest.mock import patch

from agent import research


class ReplayTests(unittest.TestCase):
    @patch('socket.create_connection', side_effect=AssertionError('offline'))
    def test_replay_tracks_coverage_and_observed_runs(self, unused):
        d = research.replay()
        self.assertEqual((len(d['trace']), d['raw'], len(d['papers']), d['failures']), (10, 66, 59, 5))
        self.assertEqual(d['patents'], [])
        self.assertEqual(d['coverage'], 'INCOMPLETE')
        self.assertEqual(d['winner'], 'AdamSOpen')
        self.assertAlmostEqual(d['stats']['AdamSOpen']['test'], 3.71777, places=5)
        self.assertEqual((d['fallback'], d['calls']), (3577, 4800))
        self.assertEqual(len(d['ideas']), 3)
        self.assertTrue(1.67e-15 < d['identity'] < 1.68e-15)
        self.assertIn('Denman', d['summary'])
        self.assertEqual(len(d['manual']), 3)

    def test_margin_changes_eligibility_not_the_underlying_measurements(self):
        wide = research.replay(.12)
        self.assertEqual(wide['winner'], 'AdamS5')
        self.assertFalse(research.replay()['stats']['AdamS5']['accept'])
        self.assertEqual(wide['stats']['AdamS5']['ms'], 7.42735)
        for invalid in (-.1, 1.1, float('nan')):
            with self.assertRaises(ValueError):
                research.replay(invalid)
