import unittest
from agent.scout import merge, assess, choose, safe_plan


class AgentTests(unittest.TestCase):
    def test_cli_patent_tool_uses_public_index(self):
        from agent import scout
        calls=[]
        def get(url):
            calls.append(url)
            return b'{"data":[{"ucid":"US123456B2","title":"Neural network","publicationDate":"2025-11-04"}]}'
        self.assertIn('s2pat',scout.TOOLS)
        self.assertNotIn('patents',scout.TOOLS)
        rows=list(scout.TOOLS['s2pat']('neural network',get))
        self.assertIn('/patent/search?',calls[0])
        self.assertIn('/US123456B2?',rows[0][1])

    def test_failure_is_not_negative_evidence(self):
        self.assertEqual(assess([], 2), 'INCOMPLETE')
        self.assertEqual(assess([], 0), 'EMPTY')

    def test_merge_title_keeps_provenance(self):
        a = dict(title='A: Newton–Schulz method', url='https://a', source='arxiv', year='2025', hits=['R1'])
        b = dict(a, title='A Newton Schulz Method', source='crossref', hits=['R2'])
        merged = merge([a, b])
        self.assertEqual(len(merged), 1)
        self.assertEqual(merged[0]['hits'], ['R1', 'R2'])
        self.assertEqual(len(merged[0]['sources']), 2)

    def test_close_title_forces_manual_review(self):
        self.assertEqual(assess([{'features': ['method', 'evidence', 'evaluation']}], 0), 'REVIEW')

    def test_observation_changes_next_tool(self):
        self.assertNotEqual(choose([]), choose([{'features':['method','evidence']}]))

    def test_model_cannot_introduce_a_tool(self):
        self.assertFalse(safe_plan({'action':'shell','query':'dir'}))
        self.assertTrue(safe_plan({'action':'crossref','query':'matrix square root'}))
