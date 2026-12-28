import unittest
from engine import analyze, demo_csv, results_csv

class FeedbackDataTest(unittest.TestCase):
    def test_identity_and_features(self):
        raw=demo_csv()
        baseline=analyze(raw,use_ml=False)
        ml=analyze(raw,ml_sensitivity='high')
        self.assertEqual(baseline['dataset_id'],ml['dataset_id'])
        self.assertEqual(len(ml['dataset_id']),64)
        self.assertEqual([t['learning_features'] for t in baseline['transactions']],
                         [t['learning_features'] for t in ml['transactions']])
        self.assertTrue(all(len(t['learning_features'])==8 for t in ml['transactions']))
        self.assertEqual(results_csv(baseline).splitlines()[0],'TRANSACTION_ID,RISK_SCORE')
        altered=analyze(raw.replace('T000001','T_OTHER',1),use_ml=False)
        self.assertNotEqual(baseline['dataset_id'],altered['dataset_id'])
