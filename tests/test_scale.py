import gzip, io, json, subprocess, unittest
from pathlib import Path
from wsgiref.util import setup_testing_defaults
from app import app, MAX_BYTES, ANALYSIS_SLOT
from engine import analyze, MAX_ROWS, DataError

ROOT=Path(__file__).resolve().parents[1]
class ScaleTests(unittest.TestCase):
    def test_batch_cross_file_chain(self):
        files=[{'raw':'id,sender,recipient,amount,time\n1,A,B,100,2026-01-01 10:00\n2,B,C,99,2026-01-01 10:05'},
               {'raw':'id;sender;recipient;amount;time\n2;B;C;99;2026-01-01 10:05\n3;C;A;98;2026-01-01 10:10'}]
        script="const fs=require('fs'),vm=require('vm');const c=vm.createContext({crypto:require('node:crypto').webcrypto,files:JSON.parse(fs.readFileSync(0,'utf8'))});vm.runInContext(fs.readFileSync('static/privacy.js','utf8'),c);console.log(vm.runInContext('privacyPrepareBatch(files).csv',c));"
        raw=subprocess.check_output(['node','-e',script],input=json.dumps(files),text=True,cwd=ROOT)
        d=analyze(raw,use_ml=False)
        self.assertEqual(d['stats']['count'],3)
        self.assertTrue(all('cycle' in t['signals'] for t in d['transactions']))
    def test_large_over_previous_limit(self):
        raw='id,sender,recipient,amount,time\n'+'\n'.join(f'{i},A{i},B{i},100,2026-01-01' for i in range(10001))
        d=analyze(raw,use_ml=False)
        self.assertEqual(d['stats']['count'],10001)
        self.assertEqual(len(d['accounts']),20002)
    def test_rows_limit(self):
        raw='id,sender,recipient,amount,time\n'+'\n'.join(f'{i},A,B,100,2026-01-01' for i in range(MAX_ROWS+1))
        with self.assertRaises(DataError):analyze(raw,use_ml=False)
    def call(self,length,body,gzip_response=False):
        env={};setup_testing_defaults(env)
        env.update(PATH_INFO='/api/analyze',REQUEST_METHOD='POST',CONTENT_TYPE='application/json',CONTENT_LENGTH=str(length),HTTP_ACCEPT_ENCODING='gzip' if gzip_response else '',**{'wsgi.input':io.BytesIO(body)})
        seen={}
        def start(status,headers):seen.update(status=status,headers=dict(headers))
        result=app(env,start)
        try:seen['body']=b''.join(result)
        finally:
            if hasattr(result,'close'):result.close()
        return seen
    def test_request_limit_and_gzip(self):
        self.assertEqual(self.call(MAX_BYTES+1,b'')['status'],'413 Payload Too Large')
        raw='id,sender,recipient,amount,time\nTX_'+('1'*32)+',ACC_'+('2'*32)+',ACC_'+('3'*32)+',100,2026-01-01'
        body=json.dumps({'csv':raw,'ml':False}).encode()
        response=self.call(len(body),body,True)
        self.assertEqual(response['status'],'200 OK')
        self.assertEqual(response['headers']['Content-Encoding'],'gzip')
        self.assertEqual(json.loads(gzip.decompress(response['body']))['stats']['count'],1)
        self.assertTrue(ANALYSIS_SLOT.acquire(blocking=False));ANALYSIS_SLOT.release()
    def test_busy(self):
        self.assertTrue(ANALYSIS_SLOT.acquire(blocking=False))
        try:self.assertEqual(self.call(2,b'{}')['status'],'503 Service Unavailable')
        finally:ANALYSIS_SLOT.release()

if __name__=='__main__':unittest.main()
