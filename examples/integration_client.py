"""Local demonstration of the protected JSON connector using synthetic operations only.

Start TRACE with TRACE_INTEGRATION_KEY set, then run this script with the same
environment variable. The connector keeps bounded history in memory. It never
reads a bank account, real customer data, or a CSV.
"""
import json
import os
import sys
import time
from pathlib import Path
from urllib.request import Request,urlopen
from urllib.error import HTTPError

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from live_stream import demo_rows

def main():
    token=os.environ.get('TRACE_INTEGRATION_KEY','')
    if len(token)<32:raise SystemExit('Configure TRACE_INTEGRATION_KEY on the local test server and client (32+ characters).')
    history,events=demo_rows()
    endpoint='http://127.0.0.1:'+str(int(os.environ.get('PORT','8000')))+'/api/integrations/analyze'
    for offset in range(0,12,3):
        new=events[offset:offset+3]
        request=Request(endpoint,data=json.dumps({'history':history,'events':new,'ml':True,'ml_sensitivity':'standard'}).encode(),
                        headers={'Content-Type':'application/json','Authorization':'Bearer '+token},method='POST')
        for attempt in range(3):
            try:
                with urlopen(request,timeout=30) as response:result=json.load(response)
                break
            except HTTPError as exc:
                if exc.code==503 and attempt<2:time.sleep(2**attempt);continue
                raise SystemExit(f'Connector error: HTTP {exc.code}') from None
        high=sum(t['level']=='high' for t in result['transactions'])
        print(f"Accepted: {result['accepted_new']} · context: {result['processed']} · high risk among new: {high}",flush=True)
        history.extend(new)
        time.sleep(1)
if __name__=='__main__':main()
