import unittest, csv, io
from engine import analyze, demo_csv, results_csv, DataError

class EngineTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.r=analyze(demo_csv(),use_ml=False)
    def test_demo(self):
        self.assertEqual(len(self.r['transactions']),1000)
        self.assertEqual(len({t['id'] for t in self.r['transactions']}),1000)
        self.assertTrue(self.r['chains'])
        for t in self.r['transactions']:
            self.assertTrue(0<=t['score']<=100)
            self.assertTrue(1<=len(t['reasons'])<=3)
            self.assertEqual(t['level'],'high' if t['score']>=70 else 'medium' if t['score']>=40 else 'low')
        for a in self.r['accounts']:
            self.assertTrue(1<=len(a['reasons'])<=3)
    def test_custom(self):
        for key in ['weekend','same_amount','refund','digits','geo','cycle','transit','mirror','cluster','dormant']:
            self.assertTrue(any(key in t['signals'] for t in self.r['transactions']),key)
    def test_csv(self):
        rows=list(csv.reader(io.StringIO(results_csv(self.r))))
        self.assertEqual(rows[0],['TRANSACTION_ID','RISK_SCORE'])
        self.assertEqual(len(rows),1001)
        self.assertEqual(rows[1:],[ [t['id'],str(t['score'])] for t in self.r['transactions']])
    def test_missing_optional(self):
        r=analyze('id,from,to,amount,timestamp\n001,A,B,100,2026-11-01 10:00\n',use_ml=False)
        self.assertEqual(r['transactions'][0]['id'],'001')
        self.assertFalse(next(x for x in r['rules'] if x['id']=='geo')['available'])
        self.assertFalse(next(x for x in r['rules'] if x['id']=='refund')['available'])
    def test_mapping(self):
        r=analyze('x;y;z;a;b\n001;A;B;100,50;2026-11-01 10:00\n',{'id':'x','sender':'y','recipient':'z','amount':'a','time':'b'},False)
        self.assertEqual(r['transactions'][0]['amount'],100.5)
    def test_validation(self):
        for bad in ['', 'id,amount\n1,2','id,from,to,amount,timestamp\nA,B,C,-3,2026-01-01']:
            with self.assertRaises(DataError):analyze(bad,use_ml=False)
        with self.assertRaises(DataError):
            analyze('id,from,to,amount,timestamp\n1,A,B,50,2026-11-01\n1,B,C,20,2026-11-01',use_ml=False)
    def test_date_only(self):
        r=analyze('id,from,to,amount,timestamp\nA,B,C,20,2026-11-01\n',use_ml=False)
        self.assertNotIn('night',r['transactions'][0]['signals'])
        self.assertFalse(next(x for x in r['rules'] if x['id']=='night')['available'])
if __name__=='__main__':unittest.main()
