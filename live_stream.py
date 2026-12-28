"""Stateless synthetic stream and protected, bounded JSON batch ingestion.

No bank connection, payment execution, user account access or persistent storage.
"""
import csv
import io
import random
from datetime import datetime,timedelta
from engine import analyze, DataError, ML_SENSITIVITY

FIELDS=('id','sender','recipient','amount','time','type','status','geo','currency','created')
REQUIRED=set(FIELDS[:5])
LIVE_HISTORY_LIMIT=2000
LIVE_EVENT_LIMIT=100
DEMO_TOTAL=120
DEMO_HISTORY=80

def canonical_rows(rows):
    """Only the existing analytical allowlist; raw identifiers rejected by API validator."""
    result=[]
    for row in rows:
        if not isinstance(row,dict) or not REQUIRED<=row.keys() or not row.keys()<=set(FIELDS):
            raise DataError('Недопустимая структура операции.')
        if any(not isinstance(v,str) or len(v)>160 or v!=v.strip() for v in row.values()):
            raise DataError('Значения должны быть короткими строками без крайних пробелов.')
        if any(not row[k] for k in REQUIRED):
            raise DataError('Обязательные поля не могут быть пустыми.')
        result.append({k:row.get(k,'') for k in FIELDS})
    return result

def merge_batch(history,events):
    if not isinstance(history,list) or not isinstance(events,list) or not events:
        raise DataError('Ожидаются массивы history и непустой events.')
    if len(history)+len(events)>LIVE_HISTORY_LIMIT or len(events)>LIVE_EVENT_LIMIT:
        raise DataError('Лимит: 2000 операций с историей, 100 новых за запрос.')
    h=canonical_rows(history);e=canonical_rows(events)
    rows=[];seen={};new_ids=[];duplicates=0
    for is_new,part in ((False,h),(True,e)):
        for row in part:
            tid=row['id']
            if tid in seen:
                if seen[tid]!=row:raise DataError('Конфликт повторяющихся идентификаторов.')
                duplicates+=1;continue
            seen[tid]=row;rows.append(row)
            if is_new:new_ids.append(tid)
    return rows,new_ids,duplicates

def to_csv(rows):
    # Drop entirely absent optional fields so the engine correctly flags unavailable signals.
    keys=[k for k in FIELDS if k in REQUIRED or any(r.get(k,'') for r in rows)]
    buf=io.StringIO();writer=csv.DictWriter(buf,fieldnames=keys,extrasaction='ignore')
    writer.writeheader();writer.writerows(rows)
    return buf.getvalue()

def analyze_snapshot(rows,validator,ml=True,sensitivity='standard'):
    raw=to_csv(rows);validator(raw)
    if type(ml) is not bool or not isinstance(sensitivity,str) or sensitivity not in ML_SENSITIVITY:
        raise DataError('Некорректные настройки ML.')
    mapping={k:k for k in next(csv.reader(io.StringIO(raw)))}
    return analyze(raw,mapping,use_ml=ml,ml_sensitivity=sensitivity)

def _account(i):return 'ACC_'+format(i,'032x')
def _tx(i):return 'TX_'+format(i,'032x')

def demo_rows():
    """Stable, clearly synthetic scenario. No real dates, names or accounts."""
    rng=random.Random(173);base=datetime(2026,1,5,9,0)
    history=[];events=[]
    def row(i,a,b,amount,dt,geo=1):
        return {'id':_tx(i),'sender':_account(a),'recipient':_account(b),'amount':str(amount),
                'time':dt.isoformat(sep=' '),'currency':'KZT','geo':'GEO_'+format(geo,'032x'),
                'type':'other','status':'other'}
    # Eight historical days establish directional profiles for multiple accounts.
    for i in range(DEMO_HISTORY):
        day,slot=divmod(i,10);a=1+slot;b=21+slot
        # One synthetic account has habitually larger transfers.
        amount=(900000+rng.randrange(0,100001,5000)) if a==10 else rng.randrange(5000,18001,500)
        history.append(row(i+1,a,b,amount,base+timedelta(days=day,hours=slot%7)))
    live_start=base+timedelta(days=8,hours=-8)
    # Explicitly fictional sequences for testing the detector.
    # Scores are never hard-coded; the engine evaluates every received prefix.
    presets={0:(1,21,12500,1),1:(10,30,970000,1),
             2:(2,22,850000,2),3:(22,41,830000,2),4:(41,2,810000,2),
             5:(3,23,12000,1),6:(4,24,9500,1)}
    for i in range(DEMO_TOTAL):
        dt=live_start+timedelta(minutes=i*3)
        if i in presets:a,b,amount,geo=presets[i]
        elif 18<=i<=22:a,b,amount,geo=5,50+i,22222,1
        elif 50<=i<=55:a,b,amount,geo=60+i,29,rng.randrange(10000,30001,1000),1
        else:
            a=rng.randrange(1,11);b=20+a
            amount=(950000+rng.randrange(-50000,50001,5000)) if a==10 else rng.randrange(5000,18001,500)
            geo=1
        events.append(row(DEMO_HISTORY+i+1,a,b,amount,dt,geo))
    return history,events

def demo_snapshot(after,limit,validator,ml=True,sensitivity='standard'):
    if not (0<=after<=DEMO_TOTAL and 1<=limit<=10):
        raise DataError('Некорректная позиция или размер пакета.')
    history,events=demo_rows();cursor=min(after+limit,DEMO_TOTAL)
    received=events[:cursor]
    result=analyze_snapshot(history+received,validator,ml,sensitivity)
    return {'source':'synthetic','cursor':cursor,'total':DEMO_TOTAL,'history_count':len(history),
            'event_ids':[r['id'] for r in received],'new_ids':[r['id'] for r in events[after:cursor]],
            'result':result}
