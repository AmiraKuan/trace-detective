"""Optional benchmark: python tests/benchmark_scale.py normal 50000 [high].
Use synthetic rows only; reports peak process RSS, not hosted service measurements.
"""
import sys,io,json,resource,time,datetime,random
from wsgiref.util import setup_testing_defaults
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from app import app
mode=sys.argv[1] if len(sys.argv)>1 else 'normal';n=int(sys.argv[2]) if len(sys.argv)>2 else 50000;rng=random.Random(11);base=datetime.datetime(2026,1,1,9)
def acc(n):return 'ACC_'+format(n,'032x')
def tx(i):
    if mode=='dense':
        a=1+i%2;b=2-i%2;dt=base+datetime.timedelta(seconds=i);amt=1000
    elif mode=='unique':
        a=2*i;b=2*i+1;dt=base+datetime.timedelta(seconds=i*70);amt=rng.randrange(100,100001)
    else:
        a=rng.randrange(1,2001);b=rng.randrange(1,2001);dt=base+datetime.timedelta(seconds=i*130);amt=rng.randrange(100,100001)
    return f'TX_{i:032x},{acc(a)},{acc(b)},{amt},{dt.isoformat(sep=" ")},KZT'
raw='id,sender,recipient,amount,time,currency\n'+'\n'.join(tx(i) for i in range(n))
body=json.dumps({'csv':raw,'ml':True,'ml_sensitivity':sys.argv[3] if len(sys.argv)>3 else 'standard'}).encode();del raw
env={};setup_testing_defaults(env);env.update(PATH_INFO='/api/analyze',REQUEST_METHOD='POST',CONTENT_TYPE='application/json',CONTENT_LENGTH=str(len(body)),HTTP_ACCEPT_ENCODING='gzip',**{'wsgi.input':io.BytesIO(body)})
status={};start=time.perf_counter()
def response(s,h):status.update(status=s,headers=dict(h))
r=app(env,response);elapsed=time.perf_counter()-start
size=sum(map(len,r));print(mode,n,status['status'], 'analysis sec',round(elapsed,2),'total sec',round(time.perf_counter()-start,2),'compressed bytes',size,'RSS MiB',round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/1024,1),flush=True)
