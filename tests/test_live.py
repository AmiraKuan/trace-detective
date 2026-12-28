import io,json,unittest,os
from unittest.mock import patch
from wsgiref.util import setup_testing_defaults
from app import app
from live_stream import demo_rows,DEMO_HISTORY,DEMO_TOTAL,LIVE_HISTORY_LIMIT

TOKEN='test-only-not-production-token-123456'
def call(path,query='',payload=None,token=None):
    env={};setup_testing_defaults(env)
    env.update(PATH_INFO=path,REQUEST_METHOD='POST' if payload is not None else 'GET',QUERY_STRING=query)
    if payload is not None:
        raw=json.dumps(payload).encode()
        env.update(CONTENT_TYPE='application/json',CONTENT_LENGTH=str(len(raw)),**{'wsgi.input':io.BytesIO(raw)})
    if token is not None:env['HTTP_AUTHORIZATION']='Bearer '+token
    out={}
    def start(s,h):out.update(status=s,headers=dict(h))
    out['body']=b''.join(app(env,start))
    return out
def unpack(r):return json.loads(r['body'])

class LiveTests(unittest.TestCase):
    def test_stream_prefix_real_scores(self):
        a=unpack(call('/api/live/demo','after=0&limit=3'))
        b=unpack(call('/api/live/demo','after=3&limit=3'))
        self.assertEqual(a['cursor'],3);self.assertEqual(b['cursor'],6)
        self.assertEqual(len(a['result']['transactions']),DEMO_HISTORY+3)
        self.assertEqual(len(b['result']['transactions']),DEMO_HISTORY+6)
        self.assertEqual(a['event_ids'],b['event_ids'][:3])
        self.assertFalse(set(a['new_ids'])&set(b['new_ids']))
        self.assertEqual(b['source'],'synthetic')
        self.assertTrue(b['result']['ml_config']['active'])
        self.assertTrue(any(t['score']>=70 and 'cycle' in t['signals'] for t in b['result']['transactions'] if t['id'] in b['new_ids']))
        self.assertTrue(any(t['score']>=70 and 'cycle' in t['signals'] for t in b['result']['transactions'] if t['id'] in a['new_ids']))
        self.assertTrue(all(t['score']==t['score_breakdown']['score'] for t in b['result']['transactions']))
    def test_reproducibility_modes_end_and_errors(self):
        r=call('/api/live/demo','after=119&limit=3&ml=0')
        self.assertEqual(r['status'],'200 OK')
        d=unpack(r);self.assertEqual(d['cursor'],DEMO_TOTAL)
        self.assertEqual(len(d['new_ids']),1);self.assertFalse(d['result']['ml_config']['active'])
        for q in ['after=-1','after=121','limit=0','limit=11','ml=wrong','ml_sensitivity=wrong']:
            self.assertEqual(call('/api/live/demo',q)['status'],'400 Bad Request',q)
        a=unpack(call('/api/live/demo','after=0&limit=1&ml_sensitivity=high'))
        b=unpack(call('/api/live/demo','after=0&limit=1&ml_sensitivity=high'))
        self.assertEqual(a,b);self.assertEqual(a['result']['ml_config']['mode'],'high')
        self.assertEqual(call('/static/live.js')['status'],'200 OK')
    def test_integration_disabled_and_auth(self):
        with patch.dict(os.environ,{'TRACE_INTEGRATION_KEY':''}):
            self.assertEqual(call('/api/integrations/analyze',payload={})['status'],'503 Service Unavailable')
        with patch.dict(os.environ,{'TRACE_INTEGRATION_KEY':TOKEN}):
            self.assertEqual(call('/api/integrations/analyze',payload={})['status'],'401 Unauthorized')
            self.assertEqual(call('/api/integrations/analyze',payload={},token='incorrect')['status'],'401 Unauthorized')
    def test_integration_new_ids_and_duplicates(self):
        h,e=demo_rows()
        with patch.dict(os.environ,{'TRACE_INTEGRATION_KEY':TOKEN}):
            d=unpack(call('/api/integrations/analyze',payload={'history':h+e[:3],'events':[e[2],*e[3:6]],'ml':False},token=TOKEN))
            self.assertEqual(d['processed'],DEMO_HISTORY+6);self.assertEqual(d['accepted_new'],3);self.assertEqual(d['duplicates'],1)
            self.assertEqual({t['id'] for t in d['transactions']},{t['id'] for t in e[3:6]})
            self.assertTrue(any('cycle' in t['signals'] for t in d['transactions']))
            self.assertTrue(any(t['id']==e[2]['id'] and t['score']>=70 for t in d['scores']))
            for bad in [
                {'history':h,'events':[{**e[0],'sender':'Confidential Name'}]},
                {'events':[{**e[0],'extra':'Confidential Name'}]},
                {'history':h+[e[0]],'events':[{**e[0],'amount':'999'}]},
                {'events':e[:101]}, {'history':[h[0]]*LIVE_HISTORY_LIMIT,'events':[e[0]]},
                {'events':[e[0]],'ml':'yes'}, {'events':[e[0]],'extra':'secret'}]:
                r=call('/api/integrations/analyze',payload=bad,token=TOKEN)
                self.assertEqual(r['status'],'400 Bad Request',bad.keys())
                self.assertNotIn(b'Confidential Name',r['body'])
                self.assertNotIn(TOKEN.encode(),r['body'])
            # Even after bad input there is no lock or state left behind.
            again=unpack(call('/api/integrations/analyze',payload={'events':[e[0]],'ml':False},token=TOKEN))
            self.assertEqual(again['processed'],1)

if __name__=='__main__':unittest.main()
