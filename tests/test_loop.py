import unittest
from agent.loop import decide


class LoopTests(unittest.TestCase):
    def test_planner_uses_validation_not_test(self):
        rows=[dict(method=m, seed=str(i), val_bpb=v, step_ms=ms, test_bpb='forbidden')
              for i in range(5) for m,v,ms in [('AdamS',3.7,10),('AdamSShort',4.,8),('AdamSSingle',4.1,9),
                                             ('AdamSOpen',3.705,9),('AdamSPair',3.701,11),('AdamS5',3.8,7)]]
        self.assertEqual(decide(rows)[1],'AdamSOpen')
        for r in rows:
            if r['method']=='AdamSOpen':
                r['val_bpb']=4.1
        self.assertEqual(decide(rows)[1],'AdamS')

    def test_reject_empty_trials(self):
        with self.assertRaises(ValueError):
            decide([])
