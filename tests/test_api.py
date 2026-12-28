import io,json,unittest,subprocess,os,base64
from unittest.mock import patch
from pathlib import Path
from wsgiref.util import setup_testing_defaults
from app import app
from engine import demo_csv

def call(path,method='GET',payload=None,query='',auth=''):
    env={};setup_testing_defaults(env)
    env['HTTP_AUTHORIZATION']=auth;env['PATH_INFO']=path;env['REQUEST_METHOD']=method;env['QUERY_STRING']=query
    raw=json.dumps(payload).encode('utf-8') if payload is not None else b''
    env['CONTENT_TYPE']='application/json';env['CONTENT_LENGTH']=str(len(raw));env['wsgi.input']=io.BytesIO(raw)
    seen={}
    def start(status,headers):seen.update(status=status,headers=dict(headers))
    seen['body']=b''.join(app(env,start))
    return seen
def protected(raw,mapping=None):
    script="const fs=require('fs'),vm=require('vm');const c=vm.createContext({crypto:require('node:crypto').webcrypto,input:JSON.parse(fs.readFileSync(0,'utf8'))});vm.runInContext(fs.readFileSync('static/privacy.js','utf8'),c);console.log(vm.runInContext('privacyPrepare(input.raw,input.mapping).csv',c));"
    return subprocess.check_output(['node','-e',script],input=json.dumps({'raw':raw,'mapping':mapping or {}}),text=True,cwd=Path(__file__).resolve().parents[1])
class ApiTest(unittest.TestCase):
    def test_static(self):
        for path in ['/', '/static/app.js','/static/style.css','/health','/demo.csv']:
            self.assertEqual(call(path)['status'],'200 OK')
    def test_optional_auth(self):
        with patch.dict(os.environ,{'ORBITRACE_ANALYST_USER':'tester','ORBITRACE_ANALYST_PASSWORD':'long-test-password-123'}):
            self.assertEqual(call('/')['status'],'401 Unauthorized')
            self.assertEqual(call('/api/demo')['status'],'401 Unauthorized')
            self.assertEqual(call('/health')['status'],'200 OK')
            token='Basic '+base64.b64encode(b'tester:long-test-password-123').decode()
            self.assertEqual(call('/',auth=token)['status'],'200 OK')
        self.assertEqual(call('/static/orbit-logo.svg')['status'],'200 OK')
    def test_upload(self):
        r=call('/api/analyze','POST',{'csv':protected(demo_csv()),'ml':False})
        self.assertEqual(r['status'],'200 OK')
        self.assertEqual(json.loads(r['body'])['stats']['count'],1000)
    def test_explanation_payload(self):
        r=call('/api/demo')
        self.assertEqual(r['status'],'200 OK')
        data=json.loads(r['body'])
        self.assertTrue(all(t['score_breakdown']['score']==t['score'] for t in data['transactions']))
        self.assertTrue(all('ml_explanation' in t for t in data['transactions']))
        if data['ml_status'].startswith('Активен'):
            t=next(t for t in data['transactions'] if 'ml' in t['signals'])
            self.assertEqual(len(t['ml_explanation']['features']),8)
    def test_raw_rejected(self):
        self.assertEqual(call('/api/analyze','POST',{'csv':demo_csv()})['status'],'400 Bad Request')
    def test_bad_headers(self):
        r=call('/api/analyze','POST',{'csv':'a,b\n1,2'})
        self.assertEqual(r['status'],'400 Bad Request')
        self.assertEqual(json.loads(r['body'])['headers'],[])
    def test_mapping(self):
        r=call('/api/analyze','POST',{'csv':protected('x;y;z;a;b\n1;A;B;100;2026-11-01 10:00\n',{'id':'x','sender':'y','recipient':'z','amount':'a','time':'b'})})
        self.assertEqual(r['status'],'200 OK')
    def test_sensitivity_api(self):
        raw=protected(demo_csv())
        for mode in ('low','high'):
            demo=call('/api/demo',query='ml_sensitivity='+mode)
            upload=call('/api/analyze','POST',{'csv':raw,'ml_sensitivity':mode})
            self.assertEqual(demo['status'],'200 OK')
            self.assertEqual(upload['status'],'200 OK')
            d,u=[json.loads(r['body']) for r in (demo,upload)]
            self.assertEqual(d['ml_config']['mode'],mode)
            self.assertEqual(d['ml_config'],u['ml_config'])
            self.assertEqual([t['score'] for t in d['transactions']],[t['score'] for t in u['transactions']])
        self.assertEqual(call('/api/demo',query='ml_sensitivity=invalid')['status'],'400 Bad Request')
        self.assertEqual(call('/api/analyze','POST',{'csv':raw,'ml_sensitivity':'invalid'})['status'],'400 Bad Request')
