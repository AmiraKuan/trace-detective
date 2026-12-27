import csv
import io
import math
import unittest
from collections import Counter
from engine import analyze, demo_csv, score_breakdown, explain_ml, ML_FEATURES, RULES, CAPS, GROUPS

class ExplainabilityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rules_only=analyze(demo_csv(),use_ml=False)
        cls.with_ml=analyze(demo_csv(),use_ml=True)

    def test_all_scores_reconcile(self):
        for result in (self.rules_only,self.with_ml):
            for t in result['transactions']:
                with self.subTest(id=t['id']):
                    b=t['score_breakdown']
                    raw=Counter()
                    for code in t['signals']:
                        cat,weight,_=RULES[code]
                        raw[cat]+=weight
                    self.assertEqual(b['raw'],sum(raw.values()))
                    for c in b['categories']:
                        self.assertEqual(c['raw'],raw[c['id']])
                        self.assertEqual(c['applied'],min(raw[c['id']],CAPS[c['id']]))
                    self.assertEqual(b['raw']-b['category_reduction']-b['final_reduction'],t['score'])
                    self.assertEqual(b['rules_only']+b['ml_effect'],t['score'])
                    self.assertEqual(b['score'],t['score'])

    def test_caps(self):
        all_rules=Counter()
        for cat,weight,_ in RULES.values():
            all_rules[cat]+=weight
        b=score_breakdown(all_rules)
        self.assertEqual(b['score'],100)
        self.assertEqual(b['ml_effect'],0)
        self.assertGreater(b['final_reduction'],0)
        self.assertGreater(b['category_reduction'],0)

    def test_personal_history_evidence(self):
        raw='id,from,to,amount,timestamp\n'+''.join(
            f'{i},A,B,100,2026-01-0{i} 10:00\n' for i in range(1,4))
        raw+='4,A,B,1000,2026-01-04 10:00\n'
        t=analyze(raw,use_ml=False)['transactions'][-1]
        self.assertIn('large',t['signals'])
        self.assertIn('3 предыдущих',t['details']['large'])
        self.assertIn('10.0 раза',t['details']['large'])

    def test_ml_status_and_actual_effect(self):
        if not self.with_ml['ml_status'].startswith('Активен'):
            self.skipTest('scikit-learn unavailable')
        baseline={t['id']:t for t in self.rules_only['transactions']}
        flagged=0
        for t in self.with_ml['transactions']:
            m=t['ml_explanation']
            b=t['score_breakdown']
            self.assertEqual(b['rules_only'],baseline[t['id']]['score'])
            self.assertEqual('ml' in t['signals'],m['status']=='flagged')
            self.assertTrue(math.isfinite(m['decision']))
            if m['status']=='flagged':
                flagged+=1
                self.assertLess(m['decision'],0)
                self.assertEqual({f['id'] for f in m['features']},{k for k,_ in ML_FEATURES})
                self.assertTrue(all(math.isfinite(f['delta']) for f in m['features']))
                self.assertEqual(b['ml_effect'],min(10,100-b['rules_only']))
            else:
                self.assertGreaterEqual(m['decision'],0)
                self.assertEqual(b['ml_effect'],0)
        self.assertGreater(flagged,0)

    def test_local_explanations_match_model(self):
        try:
            import numpy as np
            from sklearn.ensemble import IsolationForest
        except ImportError:
            self.skipTest('scikit-learn unavailable')
        rng=np.random.default_rng(27)
        features=rng.integers(0,7,size=(100,len(ML_FEATURES))).astype(float)
        features[-1]=[12,23,6,7,7,50,50,10]
        model=IsolationForest(random_state=42,contamination=.08).fit(features)
        labels=model.predict(features)
        explanation=explain_ml(model,features,labels)
        ref=np.sort(features,axis=0)[(len(features)-1)//2]
        for i in np.flatnonzero(labels<0):
            for f in explanation[i]['features']:
                j=[k for k,_ in ML_FEATURES].index(f['id'])
                variant=features[i].copy()
                variant[j]=ref[j]
                expected=model.decision_function([variant])[0]-model.decision_function([features[i]])[0]
                self.assertAlmostEqual(f['delta'],expected,places=10)

    def test_unavailable_ml_and_accounts(self):
        for t in self.rules_only['transactions']:
            self.assertEqual(t['ml_explanation']['status'],'unavailable')
            self.assertEqual(t['score_breakdown']['ml_effect'],0)
        tx={t['id']:t for t in self.with_ml['transactions']}
        for a in self.with_ml['accounts']:
            t=tx[a['top_transaction_id']]
            self.assertIn(a['id'],(t['sender'],t['recipient']))
            self.assertEqual(t['score'],a['score'])
        short=analyze('id,from,to,amount,timestamp\n1,A,B,10,2026-01-01\n')
        self.assertEqual(short['transactions'][0]['ml_explanation']['status'],'unavailable')
        self.assertFalse(short['transactions'][0]['has_clock'])

if __name__=='__main__':
    unittest.main()
