import csv
import io
import math
import unittest
from pathlib import Path
from engine import analyze

def run(rows):
    raw=io.StringIO()
    writer=csv.writer(raw)
    writer.writerow(['id','from','to','amount','timestamp','currency'])
    writer.writerows(rows)
    return {t['id']:t for t in analyze(raw.getvalue(),use_ml=False)['transactions']}

class AmountProfileTests(unittest.TestCase):
    def test_wealthy_sender_and_recipient_independently(self):
        rows=[]
        for i,amount in enumerate([1_200_000,1_300_000,1_400_000],1):
            rows += [(f's{i}','S',f'R{i}',amount,f'2026-01-0{i} 10:00','KZT'),
                     (f'r{i}',f'P{i}','RICH',amount,f'2026-01-0{i} 11:00','KZT'),
                     (f'n{i}','N','M',1000,f'2026-01-0{i} 12:00','KZT')]
        rows += [('send','S','NEW_R',1_300_000,'2026-01-04 10:00','KZT'),
                 ('receive','NEW_S','RICH',1_300_000,'2026-01-04 11:00','KZT')]
        data=run(rows)
        for id,side,other in [('send','sender','recipient'),('receive','recipient','sender')]:
            t=data[id]; a=t['amount_context']
            self.assertEqual(a['source'],side)
            self.assertEqual(a[side],{'count':3,'median':1_300_000.0,'ratio':1.0})
            self.assertEqual(a[other]['count'],0)
            self.assertIsNone(a[other]['median'])
            self.assertNotIn('large',t['signals'])
            self.assertAlmostEqual(t['learning_features'][0],math.log1p(1))

    def test_either_personal_profile_can_flag_large(self):
        # The global currency median is huge, but one side is not used to this amount.
        rows=[]
        for i in range(1,4):
            rows += [(f's{i}','S',f'A{i}',1_000_000,f'2026-01-0{i} 10:00','KZT'),
                     (f'r{i}',f'B{i}','R',100,f'2026-01-0{i} 11:00','KZT')]
            for j in range(4):
                rows.append((f'big{i}-{j}',f'X{j}',f'Y{j}',10_000_000,f'2026-01-0{i} 12:00','KZT'))
        rows.append(('test','S','R',1000,'2026-01-04 10:00','KZT'))
        t=run(rows)['test']; a=t['amount_context']
        self.assertEqual(a['source'],'recipient')
        self.assertEqual(a['sender']['ratio'],.001)
        self.assertEqual(a['ratio'],10)
        self.assertIn('large',t['signals'])
        self.assertIn('входящих переводов получателя',t['details']['large'])

    def test_currency_and_timestamp_isolation(self):
        rows=[('a','S','R',100,'2026-01-01 10:00','KZT'),
              ('b','S','R',100,'2026-01-02 10:00','KZT'),
              ('usd','S','R',1000,'2026-01-02 12:00','USD'),
              ('zero','S','R',0,'2026-01-02 15:00','KZT'),
              ('c','S','R',100,'2026-01-03 10:00','KZT'),
              ('d','S','R',10000,'2026-01-03 10:00','KZT'),
              ('e','S','R',100,'2026-01-04 10:00','KZT'),
              ('late','S','R',999999,'2026-01-05 10:00','KZT')]
        data=run(list(reversed(rows)))
        for id in ['c','d']:
            a=data[id]['amount_context']
            self.assertEqual(a['source'],'currency')
            self.assertEqual(a['sender']['count'],2)
            self.assertIsNone(a['sender']['median'])
        a=data['e']['amount_context']
        self.assertEqual(a['sender']['count'],4)
        self.assertEqual(a['sender']['median'],100)
        self.assertEqual(a['recipient']['count'],4)
        self.assertEqual(a['ratio'],1)
        self.assertEqual(data['usd']['amount_context']['sender']['count'],0)

    def test_no_positive_reference(self):
        t=run([('zero','S','R',0,'2026-01-01 10:00','KZT')])['zero']
        self.assertEqual(t['amount_context']['source'],'unavailable')
        self.assertIsNone(t['amount_context']['baseline'])
        self.assertEqual(t['amount_context']['ratio'],1)
        self.assertNotIn('large',t['signals'])
        self.assertTrue(all(math.isfinite(v) for v in t['learning_features']))

    def test_millionaire_fixture(self):
        raw=(Path(__file__).parent/'fixtures/personal_amount_profile.csv').read_text()
        result=analyze(raw,ml_sensitivity='standard')
        data={t['id']:t for t in result['transactions']}
        self.assertEqual(len(data),279)
        self.assertEqual(result['ml_config']['feature_version'],'personal_amount_v3')
        for i in range(3):
            t=data[f'A30-{i}']
            self.assertEqual(t['amount_context']['confidence'],'insufficient')
            self.assertEqual(t['amount_context']['ratio'],1)
            self.assertNotIn('large',t['signals'])
        for i in range(3,8):
            t=data[f'A30-{i}']
            self.assertEqual(t['amount_context']['source'],'sender')
            self.assertGreater(t['amount_context']['ratio'],.9)
            self.assertLess(t['amount_context']['ratio'],1.1)
            self.assertNotIn('large',t['signals'])
            if result['ml_config']['active']:
                self.assertNotIn('ml',t['signals'])
                self.assertEqual(t['score'],0)
        outlier=data['OUTLIER']
        self.assertGreater(outlier['amount_context']['ratio'],6)
        self.assertIn('large',outlier['signals'])
        if result['ml_config']['active']:
            self.assertIn('ml',outlier['signals'])
            self.assertEqual(outlier['score'],40)

if __name__=='__main__':
    unittest.main()
