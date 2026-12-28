import unittest
from engine import analyze, demo_csv, results_csv, DataError, ML_SENSITIVITY

class SensitivityTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        raw=demo_csv()
        cls.modes={mode:analyze(raw,ml_sensitivity=mode) for mode in ML_SENSITIVITY}
        cls.disabled=analyze(raw,use_ml=False,ml_sensitivity='high')
        cls.default=analyze(raw)

    def test_standard_default(self):
        self.assertEqual(results_csv(self.default),results_csv(self.modes['standard']))
        self.assertEqual(self.default['ml_config']['mode'],'standard')

    def test_modes_and_rule_scores(self):
        counts=[]
        baseline={t['id']:t['score'] for t in self.disabled['transactions']}
        flags=[]
        for mode,p in ML_SENSITIVITY.items():
            result=self.modes[mode]
            config=result['ml_config']
            self.assertEqual(config['mode'],mode)
            self.assertEqual(config['contamination'],p)
            self.assertEqual(len(config['features']),8)
            found={t['id'] for t in result['transactions'] if 'ml' in t['signals']}
            counts.append(len(found))
            flags.append(found)
            self.assertEqual(config['flagged_count'],len(found))
            for t in result['transactions']:
                self.assertEqual(t['score_breakdown']['rules_only'],baseline[t['id']])
                self.assertEqual(t['score'],baseline[t['id']]+t['score_breakdown']['ml_effect'])
                self.assertLessEqual(t['score'],100)
        if self.default['ml_config']['active']:
            self.assertLess(counts[0],counts[1])
            self.assertLess(counts[1],counts[2])
            self.assertTrue(flags[0] <= flags[1] <= flags[2])
        self.assertFalse(self.disabled['ml_config']['active'])
        self.assertEqual(self.disabled['ml_config']['flagged_count'],0)

    def test_invalid_mode(self):
        for invalid in ('unknown',None,[],0):
            with self.assertRaises(DataError):
                analyze(demo_csv(),ml_sensitivity=invalid)

    def test_small_dataset(self):
        result=analyze('id,from,to,amount,timestamp\n1,A,B,10,2026-01-01\n',ml_sensitivity='high')
        self.assertFalse(result['ml_config']['active'])
        self.assertTrue(result['ml_config']['requested'])
        self.assertEqual(result['ml_config']['flagged_count'],0)
