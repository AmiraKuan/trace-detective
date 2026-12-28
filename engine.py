"""ORBITRACE: explainable, retrospective anomaly triage for CSV data.
Educational prototype; not a fraud classifier or a decision to block a payment.
"""
from collections import defaultdict, Counter
from datetime import datetime, timedelta
from decimal import Decimal, InvalidOperation
from statistics import median
from bisect import bisect_left, bisect_right, insort
from itertools import groupby
from io import StringIO
import csv, re, math, random, json, hashlib, heapq

MAX_ROWS = 50000
GROUPS = {
    'financial': 'Финансовые', 'time': 'Временные', 'behavior': 'Поведенческие',
    'graph': 'Графовые', 'flow': 'Движение средств', 'ml': 'ML-сигнал'
}
# Each signal has a category and a prototype weight. Tune only after inspecting the official data.
RULES = {
    'large': ('financial', 30, 'Необычно крупная сумма'),
    'round': ('financial', 12, 'Сумма около круглого порога'),
    'digits': ('financial', 12, 'Повторяющиеся цифры в сумме'),
    'night': ('time', 10, 'Нетипичная ночная операция'),
    'burst': ('time', 24, 'Серия переводов'),
    'weekend': ('time', 24, 'Активность только в выходные'),
    'new': ('behavior', 20, 'Новый / впервые наблюдаемый счёт'),
    'new_recipient': ('behavior', 12, 'Резкая смена получателей'),
    'same_amount': ('behavior', 32, 'Одинаковые суммы разным получателям'),
    'dormant': ('behavior', 22, 'Возобновление активности'),
    'geo': ('behavior', 30, 'Изменение географии переводов'),
    'cycle': ('graph', 40, 'Циклические переводы'),
    'mirror': ('graph', 25, 'Зеркальные переводы'),
    'cluster': ('graph', 18, 'Плотная группа счетов'),
    'fanin': ('graph', 28, 'Много отправителей на один счёт'),
    'transit': ('flow', 40, 'Транзитный перевод'),
    'refund': ('flow', 38, 'Перевод после возврата'),
    'ml': ('ml', 10, 'Статистическая аномалия (Isolation Forest)')
}
CAPS = {'financial':35,'time':30,'behavior':40,'graph':45,'flow':45,'ml':10}
ALIASES = {
 'id': ['transaction_id','transactionid','tx_id','txid','id','transaction','ид_операции','id_операции','номер_операции'],
 'sender': ['sender_account','sender_account_id','sender_id','sender','from_account','from_account_id','from_id','from','account_from','source_account','source_account_id','source','payer','payer_id','отправитель','счет_отправителя','счёт_отправителя'],
 'recipient': ['recipient_account','recipient_account_id','recipient_id','recipient','receiver_account','receiver_account_id','receiver_id','receiver','to_account','to_account_id','to_id','to','account_to','target_account','target_account_id','target','destination','destination_account','payee','payee_id','beneficiary','получатель','счет_получателя','счёт_получателя'],
 'amount': ['amount','transaction_amount','amount_kzt','sum','value','payment_amount','amount_tenge','сумма','сумма_операции'],
 'time': ['timestamp','transaction_timestamp','transaction_time','transaction_date','datetime','date_time','date','time','created_at','operation_date','operation_time','дата','время','дата_время'],
 'type': ['transaction_type','operation_type','payment_type','type','kind','тип','тип_операции'],
 'status': ['status','transaction_status','payment_status','operation_status','статус'],
 'geo': ['recipient_region','receiver_region','destination_region','recipient_country','receiver_country','destination_country','to_country','to_region','recipient_city','receiver_city','destination_city','region','country','city','география','регион_получателя','страна_получателя','город_получателя'],
 'currency': ['currency','currency_code','ccy','валюта'],
 'created': ['sender_created_at','sender_account_created_at','sender_opened_at','account_created_at','account_open_date','дата_открытия_счета']
}
REQUIRED = ['id','sender','recipient','amount','time']

class DataError(ValueError):
    def __init__(self, message, headers=None):
        super().__init__(message)
        self.headers = headers or []

def norm(s):
    return re.sub(r'[^\w]+','_',s.strip().lower()).strip('_')

def read_csv(raw, mapping=None):
    if isinstance(raw, bytes):
        for enc in ('utf-8-sig','cp1251'):
            try:
                raw=raw.decode(enc); break
            except UnicodeDecodeError: pass
        else: raise DataError('Не удалось прочитать кодировку файла.')
    if not raw.strip(): raise DataError('Файл пуст.')
    raw=raw.lstrip('\ufeff')
    try: dialect=csv.Sniffer().sniff(raw[:8192], delimiters=',;\t')
    except csv.Error: dialect=csv.excel
    reader=csv.DictReader(StringIO(raw), dialect=dialect)
    headers=reader.fieldnames or []
    if not headers or len(set(headers))!=len(headers): raise DataError('Нет заголовков или они дублируются.', headers)
    bynorm={norm(h):h for h in headers}
    actual={}
    for field,aliases in ALIASES.items():
        if mapping and field in mapping:
            if mapping[field] in headers: actual[field]=mapping[field]
        else:
            for a in aliases:
                if a in bynorm:
                    actual[field]=bynorm[a];break
    missing=[f for f in REQUIRED if f not in actual]
    if missing:
        raise DataError('Не найдены обязательные поля: '+', '.join(missing)+'. Выберите соответствующие колонки вручную.', headers)
    if len({actual[k] for k in REQUIRED}) != len(REQUIRED):
        raise DataError('Для обязательных полей выберите разные колонки.',headers)
    rows=[]; ids=set()
    for line,row in enumerate(reader,2):
        if line>MAX_ROWS+1: raise DataError(f'Максимум {MAX_ROWS} строк в прототипе.',headers)
        if None in row: raise DataError(f'Строка {line}: лишние значения. Проверьте разделители CSV.',headers)
        def val(k): return (row.get(actual.get(k,'')) or '').strip()
        try:
            tid,src,dst=val('id'),val('sender'),val('recipient')
            if not all((tid,src,dst)) or any(len(v)>160 for v in (tid,src,dst)):
                raise ValueError('пустой или слишком длинный идентификатор')
            if tid in ids: raise ValueError('повторяется ID транзакции')
            a=val('amount').replace(' ','').replace('\u00a0','').replace('\u202f','')
            if ',' in a and '.' in a:
                a=a.replace(',','') if a.rfind('.')>a.rfind(',') else a.replace('.','').replace(',','.')
            else: a=a.replace(',','.')
            amount=Decimal(a)
            if not amount.is_finite() or amount<0 or amount>Decimal('1e15'):
                raise ValueError('некорректная сумма')
            dt=parse_time(val('time'))
            created=None
            if val('created'):
                try: created=parse_time(val('created'))
                except ValueError: pass
            rows.append({'id':tid,'sender':src,'recipient':dst,'amount':float(amount),'decimal':amount,
                         'dt':dt,'has_clock':bool(re.search(r'\d{1,2}:\d{2}',val('time'))),'type':val('type')[:120],'status':val('status')[:120],
                         'geo':val('geo')[:120], 'currency':val('currency').upper()[:12] or 'KZT',
                         'created':created, 'signals':{},'links':set()})
            ids.add(tid)
        except (ValueError, InvalidOperation, OverflowError) as exc:
            raise DataError(f'Строка {line}: {exc}.', headers) from exc
    if not rows: raise DataError('Нет транзакций.',headers)
    return rows,actual

def parse_time(x):
    try:
        d=datetime.fromisoformat(x.replace('Z','+00:00'))
        # Calendar rules use the timestamp's supplied local wall time.
        return d.replace(tzinfo=None)
    except ValueError: pass
    for fmt in ('%d.%m.%Y %H:%M:%S','%d.%m.%Y %H:%M','%d.%m.%Y','%Y/%m/%d %H:%M:%S',
                '%Y/%m/%d %H:%M','%d/%m/%Y %H:%M:%S','%d/%m/%Y %H:%M','%d/%m/%Y',
                '%Y-%m-%d %H:%M:%S','%Y-%m-%d %H:%M','%Y-%m-%d'):
        try:return datetime.strptime(x,fmt)
        except ValueError: pass
    raise ValueError('не удалось распознать дату/время: '+x[:80])

def add(t, code, explanation, related=()):
    if code not in t['signals']:
        t['signals'][code]=explanation
    for r in related:
        if len(t['links'])>=t.get('link_limit',100):break
        if r['id']!=t['id']:t['links'].add(r['id'])

def level(score): return 'high' if score>=70 else 'medium' if score>=40 else 'low'

def amount_text(x): return f'{x:,.2f}'.rstrip('0').rstrip('.').replace(',',' ')
def repeated_digits(d):
    if d != d.to_integral_value(): return False
    s=str(int(d))
    return len(s)>=4 and any(len(set(s))>1 and s==(''.join(s[i%p] for i in range(len(s)))) for p in (2,3) if len(s)>=2*p) or len(s)>=4 and len(set(s))==1

# Human-readable names in feature-vector order (shared with the feedback model).
ML_SENSITIVITY = {'low': 0.02, 'standard': 0.05, 'high': 0.10}
ML_MODE_NAMES = {'low': 'Низкая', 'standard': 'Стандартная', 'high': 'Высокая'}
ML_ESTIMATORS = 100
ML_SEED = 42
ML_MIN_ROWS = 50

ML_FEATURES = (
    ('amount_ratio','Сумма относительно личного профиля (1 при недостатке истории)'),
    ('hour','Час операции'), ('weekday','День недели'),
    ('sender_count','Исходящие операции отправителя'),
    ('recipient_count','Входящие операции получателя'),
    ('sender_neighbors','Связи отправителя'),
    ('recipient_neighbors','Связи получателя'),
    ('rule_count','Количество сработавших правил'),
)

AMOUNT_PROFILE_MIN = 3
AMOUNT_LARGE_RATIO = 4
# Use the same minimum monetary denominator for rules and ML, including
# sub-unit values. No divide-by-zero or unbounded ratios from tiny inputs.
AMOUNT_DENOMINATOR_FLOOR = 1

def amount_profiles(ordered, amounts):
    """Build separate directional, currency-specific profiles from earlier rows.

    Ignore zero amounts in baselines. Rows with identical timestamps (including
    date-only rows on the same day) are assessed before any of them are inserted.
    A global currency median is displayed only when neither personal profile exists; scoring uses a neutral amount ratio.
    It is a retrospective reference, not evidence of a customer's usual behavior.
    """
    currency_median = {c:median(positive) if positive else None
                       for c,values in amounts.items()
                       for positive in [[v for v in values if v>0]]}
    outgoing=defaultdict(list); incoming=defaultdict(list)
    small_profiles=[{'count':n,'median':None,'ratio':None} for n in range(AMOUNT_PROFILE_MIN)]
    def profile(history, amount):
        n=len(history)
        if n<AMOUNT_PROFILE_MIN:
            return small_profiles[n]
        mid=(history[(n-1)//2]+history[n//2])/2
        return {'count':n,'median':mid,'ratio':amount/max(AMOUNT_DENOMINATOR_FLOOR,mid)}
    for _,group in groupby(ordered,key=lambda t:t['dt']):
        batch=list(group)
        for t in batch:
            c=t['currency']; x=t['amount']
            sender=profile(outgoing[t['sender'],c],x)
            recipient=profile(incoming[t['recipient'],c],x)
            available=[(side,p) for side,p in [('sender',sender),('recipient',recipient)] if p['ratio'] is not None]
            if available:
                source,chosen=max(available,key=lambda item:item[1]['ratio'])
                baseline=chosen['median']; ratio=chosen['ratio']
            else:
                baseline=currency_median[c]
                source='currency' if baseline is not None else 'unavailable'
                ratio=1.0  # Missing personal history is neutral for scoring and ML.
            t['amount_context']={'sender':sender,'recipient':recipient,'source':source,
                                 'baseline':baseline,'ratio':ratio,
                                 'confidence':'established' if available else 'insufficient',
                                 'reference_ratio':x/max(AMOUNT_DENOMINATOR_FLOOR,baseline) if baseline is not None else None,
                                 'min_history':AMOUNT_PROFILE_MIN,
                                 'large_threshold':AMOUNT_LARGE_RATIO,
                                 'denominator_floor':AMOUNT_DENOMINATOR_FLOOR}
        for t in batch:
            if t['amount']>0:
                insort(outgoing[t['sender'],t['currency']],t['amount'])
                insort(incoming[t['recipient'],t['currency']],t['amount'])

def display_feature(index, value):
    # Reverse the log transforms for readability. Hour/weekdays/counts retain
    # their original integer values (weekday 0 = Monday).
    if index in (0,3,4):
        value=math.expm1(float(value))
    return float(value) if index==0 else int(round(value))

def explain_ml(model, features, labels):
    """Evaluate single-feature replacements for flagged rows, not causal attributions.

    Reference values are observed lower medians in the uploaded dataset, in
    model space. Replacing one feature leaves every other value unchanged.
    A positive decision-function change means the variant is less anomalous.
    Effects need not sum and are not points or fraud probabilities.
    """
    import numpy as np
    matrix=np.asarray(features,dtype=float)
    decisions=model.decision_function(matrix)
    flagged=np.flatnonzero(np.asarray(labels)<0)
    result=[{'status':'flagged' if label<0 else 'not_flagged',
             'decision':float(decision)} for label,decision in zip(labels,decisions)]
    if not len(flagged):
        return result
    # A real observed value avoids inventing fractional hours or weekdays.
    reference=np.sort(matrix,axis=0)[(len(matrix)-1)//2]
    selected=matrix[flagged]
    # Vectorized batch: at most 8 variants per flagged transaction.
    variants=np.repeat(selected,len(ML_FEATURES),axis=0)
    indices=np.arange(len(variants))
    columns=np.tile(np.arange(len(ML_FEATURES)),len(flagged))
    variants[indices,columns]=reference[columns]
    replaced=model.decision_function(variants).reshape(len(flagged),len(ML_FEATURES))
    for row_idx,values in zip(flagged,replaced):
        base=decisions[row_idx]
        items=[]
        for j,(key,name) in enumerate(ML_FEATURES):
            items.append({'id':key,'name':name,
                          'observed':display_feature(j,matrix[row_idx,j]),
                          'reference':display_feature(j,reference[j]),
                          'delta':float(values[j]-base)})
        items.sort(key=lambda item:-item['delta'])
        result[row_idx]['features']=items
    return result

def score_breakdown(groups):
    """Exact accounting of category and final caps, preserving the original score."""
    categories=[{'id':cat,'raw':groups[cat],'cap':CAPS[cat],
                 'applied':min(CAPS[cat],groups[cat])} for cat in GROUPS]
    raw=sum(c['raw'] for c in categories)
    subtotal=sum(c['applied'] for c in categories)
    rules_only=min(100,sum(c['applied'] for c in categories if c['id']!='ml'))
    score=min(100,subtotal)
    return {'categories':categories,'raw':raw,'subtotal':subtotal,
            'category_reduction':raw-subtotal,'final_reduction':subtotal-score,
            'rules_only':rules_only,'ml_effect':score-rules_only,'score':score}

def analyze(raw, mapping=None, use_ml=True, ml_sensitivity='standard'):
    if not isinstance(ml_sensitivity,str) or ml_sensitivity not in ML_SENSITIVITY:
        raise DataError('Неизвестный режим чувствительности ML. Выберите low, standard или high.')
    contamination=ML_SENSITIVITY[ml_sensitivity]
    rows,actual=read_csv(raw,mapping)
    # Identity is based on parsed data, not ML settings or file name.
    identity_fields=('id','sender','recipient','decimal','dt','has_clock','type','status','geo','currency','created')
    digest=hashlib.sha256();digest.update(b'[')
    for i,t in enumerate(rows):
        if i:digest.update(b',')
        digest.update(json.dumps([str(t[k]) for k in identity_fields],ensure_ascii=False,separators=(',',':')).encode('utf-8'))
    digest.update(b']');dataset_id=digest.hexdigest()
    for t in rows:t['link_limit']=24 if len(rows)>10000 else 100
    ordered=sorted(rows,key=lambda t:t['dt'])  # stable input order for equal timestamps, independent of pseudonyms
    outgoing=defaultdict(list); incoming=defaultdict(list); activity=defaultdict(list)
    edges=defaultdict(list); amounts=defaultdict(list); geo_history=defaultdict(list)
    for t in ordered:
        a,b,c=t['sender'],t['recipient'],t['currency']
        outgoing[a].append(t); incoming[b].append(t); activity[a].append(t)
        if b!=a: activity[b].append(t)
        edges[a,b].append(t); amounts[c].append(t['amount'])
    med_currency={c:median(v) for c,v in amounts.items()}
    amount_profiles(ordered,amounts)
    global_start=ordered[0]['dt']; global_end=ordered[-1]['dt']
    chains=[]; chain_keys=set()
    def chain(kind, txs):
        key=(kind,tuple(t['id'] for t in txs))
        if key in chain_keys or len(chains)>=300: return
        chain_keys.add(key)
        chains.append({'kind':kind,'ids':list(key[1]),'accounts':[txs[0]['sender']]+[t['recipient'] for t in txs],
                       'currency':txs[0]['currency'],'start':txs[0]['dt'].isoformat(sep=' '),'end':txs[-1]['dt'].isoformat(sep=' '),
                       'amount':txs[0]['amount']})
    # Individual and sender-history features.
    for a,ts in outgoing.items():
        recipients=Counter(); geo_counts=Counter(); last=None
        nights=0; old=Counter(); old_max=0; geo_total=0; geo_max=0
        for idx,t in enumerate(ts):
            c=t['currency']; x=t['amount']; context=t['amount_context']
            source=context['source']; baseline=context['baseline']; ratio=context['ratio']
            if source in ('sender','recipient') and baseline is not None and ratio>=AMOUNT_LARGE_RATIO:
                direction='исходящих переводов отправителя' if source=='sender' else 'входящих переводов получателя'
                reference=f'{context[source]["count"]} предыдущих {direction} в той же валюте'
                add(t,'large',f'Сумма {amount_text(x)} {c}; медиана ({reference}) — {amount_text(baseline)} {c}. Отношение: {ratio:.1f} раза (порог {AMOUNT_LARGE_RATIO}×; знаменатель не ниже {AMOUNT_DENOMINATOR_FLOOR}).')
            # Low-strength numeric pattern; never sufficient alone.
            if x>0 and any(0.96*q<=x<q for q in (10000,50000,100000,500000,1000000)):
                add(t,'round',f'Сумма {amount_text(x)} {c} немного ниже круглого значения.')
            if repeated_digits(t['decimal']):
                add(t,'digits',f'В целой сумме {amount_text(x)} {c} повторяется цифровой узор.')
            if t['has_clock'] and t['dt'].hour<5 and (idx<5 or nights/idx<.25):
                context=f'Предыдущих исходящих операций: {idx}; истории недостаточно для устойчивого профиля.' if idx<5 else f'Из {idx} предыдущих исходящих операций ночных: {nights}.'
                add(t,'night',f'Время операции: {t["dt"]:%H:%M}. {context}')
            if last and t['dt']-last['dt']>=timedelta(days=14) and idx>=3:
                add(t,'dormant',f'Счёт возобновил исходящие переводы после перерыва в {(t["dt"]-last["dt"]).days} дн.')
            if idx>=4:
                key=ts[idx-4]['recipient'];old[key]+=1;old_max=max(old_max,old[key])
            if idx>=8 and not recipients[t['recipient']]:
                recent=ts[idx-3:idx+1]
                if old and old_max/(idx-3)>=.5 and len({p['recipient'] for p in recent if p['recipient'] not in old})>=3:
                    add(t,'new_recipient','После устойчивого круга получателей появились несколько новых получателей.')
            g=t['geo'].casefold()
            if g:
                total=geo_total
                if total>=5 and not geo_counts[g] and geo_max/total>=.65:
                    old_geo, old_count=geo_counts.most_common(1)[0]
                    add(t,'geo',f'Новый регион/страна: {t["geo"]}. Ранее {old_count} из {total} операций с географией были направлены в {old_geo}.')
                geo_counts[g]+=1;geo_total+=1;geo_max=max(geo_max,geo_counts[g])
            nights+=bool(t['has_clock'] and t['dt'].hour<5)
            last=t; recipients[t['recipient']]+=1
        # Sustained weekend-only behavior spanning more than one weekend.
        days={t['dt'].date() for t in ts}
        weekends={t['dt'].date()-timedelta(days=t['dt'].weekday()) for t in ts}
        if len(ts)>=4 and len(weekends)>=2 and all(t['dt'].weekday()>=5 for t in ts) and (global_end-global_start).days>=7:
            for t in ts: add(t,'weekend',f'Все {len(ts)} исходящих операций счёта — в выходные за разные недели.',ts)
        # Same exact amount to multiple recipients (per currency).
        groups=defaultdict(list)
        for t in ts: groups[t['currency'],t['decimal']].append(t)
        for group in groups.values():
            distinct=len({t['recipient'] for t in group})
            if len(group)>=4 and distinct>=4:
                for t in group: add(t,'same_amount',f'Одинаковая сумма направлена {distinct} разным получателям.',group)
        # Rolling windows: mark each newly covered row once. First qualifying
        # window provides bounded representative links, not repeated quadratic scans.
        clocked=[q for q in ts if q['has_clock']]
        left=0; marked=-1
        for i,t in enumerate(clocked):
            while t['dt']-clocked[left]['dt']>timedelta(minutes=10):left+=1
            if i-left+1>=4:
                evidence=clocked[left:min(i+1,left+t['link_limit']+1)]
                detail=f'За {(t["dt"]-clocked[left]["dt"]).total_seconds()/60:.1f} мин. зафиксировано {i-left+1} исходящих операций.'
                for q in clocked[max(left,marked+1):i+1]:add(q,'burst',detail,evidence)
                marked=i
    for a,ts in incoming.items():
        left=0;counts=Counter();marked=-1
        for i,t in enumerate(ts):
            counts[t['sender']]+=1
            while t['dt']-ts[left]['dt']>timedelta(hours=24):
                k=ts[left]['sender'];counts[k]-=1
                if counts[k]==0:del counts[k]
                left+=1
            if len(counts)>=5:
                evidence=ts[left:min(i+1,left+t['link_limit']+1)]
                detail=f'В наблюдаемом окне до 24 часов получено {i-left+1} операций от {len(counts)} разных отправителей.'
                for q in ts[max(left,marked+1):i+1]:add(q,'fanin',detail,evidence)
                marked=i
    # Matched chronological flows, not proof of tracing particular funds.
    flow_groups=defaultdict(list); flow_buckets=defaultdict(lambda:defaultdict(list))
    for i,t in enumerate(ordered):
        t['order']=i
        if t['has_clock']:
            key=(t['sender'],t['currency'])
            flow_groups[key].append(t);flow_buckets[key][t['amount']].append(t)
    flow_times={k:[t['dt'] for t in ts] for k,ts in flow_groups.items()}
    amount_keys={k:sorted(b) for k,b in flow_buckets.items()}
    bucket_times={k:{a:[t['dt'] for t in ts] for a,ts in b.items()} for k,b in flow_buckets.items()}
    def flow_choices(t):
        if 'flow_choices' in t:return t['flow_choices']
        key=(t['recipient'],t['currency']);ts=flow_groups.get(key,[]);times=flow_times.get(key,[])
        if not t['has_clock'] or t['amount']<=0 or not ts:
            t['flow_choices']=([],[]);return t['flow_choices']
        start=t['dt'];end=start+timedelta(hours=1);x=t['amount']
        l=bisect_right(times,start);r=bisect_right(times,end)
        amounts=amount_keys[key];al=bisect_left(amounts,.80*x);ar=bisect_right(amounts,1.05*x)
        if r-l<=4*(ar-al):
            candidates=(q for q in ts[l:r] if .80*x<=q['amount']<=1.05*x)
        else:
            # For each amount, only the first four chronological matches can
            # enter either top-four ordering. This avoids scanning dense repeats.
            def bucket_candidates():
                for a in amounts[al:ar]:
                    bt=bucket_times[key][a];bl=bisect_right(bt,start);br=bisect_right(bt,end)
                    yield from flow_buckets[key][a][bl:min(br,bl+4)]
            candidates=bucket_candidates()
        candidates=list(candidates)
        nearest=heapq.nsmallest(4,candidates,key=lambda q:(abs(q['amount']-x),q['order']))
        earliest=heapq.nsmallest(4,candidates,key=lambda q:q['order'])
        t['flow_choices']=(nearest,earliest);return t['flow_choices']
    def is_refund(t):
        s=norm(t['type']+' '+t['status'])
        return any(w in s for w in ('refund','chargeback','reversal','refunded','возврат','возвращен','возвращён','сторно'))
    for t in ordered:
        # Group bounded to avoid pathological expansion. Prefer closest amount and earliest event.
        for q in flow_choices(t)[0]:
            if q['recipient']==t['sender']:
                add(t,'mirror','Обнаружен встречный перевод близкой суммы.',[q]);add(q,'mirror','Обнаружен встречный перевод близкой суммы.',[t])
                continue
            add(t,'transit','После входящего перевода обнаружен близкий по сумме исходящий перевод через посредника.',[q])
            add(q,'transit','Сумма близка к недавнему входящему переводу счёта.',[t])
            chain('transit',[t,q])
            if is_refund(t):
                add(t,'refund','Возврат сопровождается последующим переводом третьему счёту.',[q])
                add(q,'refund','Перевод третьему лицу следует за явно обозначенным возвратом.',[t])
                chain('refund',[t,q])
            # Search time-ordered chains through three or four distinct accounts and cycles.
            def extend(path, seen):
                if len(path)>=4:return
                for n in flow_choices(path[-1])[1]:
                    full=path+[n]
                    if n['recipient']==path[0]['sender'] and len(full)>=3:
                        for item in full: add(item,'cycle','Обнаружена хронологическая замкнутая цепочка переводов близкой суммы.',full)
                        chain('cycle',full)
                    elif n['recipient'] not in seen:
                        if len(full)>=3:
                            for item in full: add(item,'transit','Операция входит в хронологическую цепочку посредников.',full)
                            chain('chain',full)
                        extend(full,seen|{n['recipient']})
            extend([t,q],{t['sender'],t['recipient'],q['recipient']})
    # Account first observed vs confirmed creation date.
    for a,ts in activity.items():
        first=ts[0]['dt']
        if len(ts)<2: continue
        ins=incoming.get(a,[]); outs=outgoing.get(a,[])
        first_in={}
        for q in ins:first_in.setdefault(q['currency'],q['dt'])
        recent=[t for t in outs if t['dt']-first<=timedelta(days=1)]
        for t in recent:
            age=t['dt']-(t['created'] or first)
            if timedelta(0)<=age<=timedelta(days=1) and (t['created'] or first-global_start>=timedelta(days=2)) and t['amount']>=2*med_currency[t['currency']] and t['currency'] in first_in and first_in[t['currency']]<=t['dt']:
                add(t,'new','Крупный исходящий перевод в начале активности '+('недавно открытого счёта.' if t['created'] else 'впервые наблюдаемого счёта (дата открытия неизвестна).'))
    # Dense local neighborhoods. Do not mark every member of a giant connected component as suspicious.
    neighbors=defaultdict(set)
    for a,b in edges:
        if a!=b: neighbors[a].add(b); neighbors[b].add(a)
    for a,b in edges:
        common=neighbors[a]&neighbors[b]
        if len(common)>=2 and a!=b:
            for t in edges[a,b]: add(t,'cluster',f'У отправителя и получателя {len(common)} общих соседей в графе переводов.')
    for t in rows:t.pop('flow_choices',None);t.pop('order',None)
    flow_groups.clear();flow_buckets.clear();flow_times.clear();amount_keys.clear();bucket_times.clear()
    # Optional statistical signal, including rule count, trained without fraud labels.
    # Same eight pre-ML inputs for every transaction; the optional feedback
    # layer can learn from them even if Isolation Forest is disabled.
    features=[[math.log1p(t['amount_context']['ratio']),t['dt'].hour,
               t['dt'].weekday(),math.log1p(len(outgoing[t['sender']])),math.log1p(len(incoming[t['recipient']])),
               len(neighbors[t['sender']]),len(neighbors[t['recipient']]),len(t['signals'])] for t in rows]
    ml_status='Отключён'
    if use_ml and len(rows)>=ML_MIN_ROWS:
        try:
            from sklearn.ensemble import IsolationForest
            model=IsolationForest(n_estimators=ML_ESTIMATORS,contamination=contamination,random_state=ML_SEED,n_jobs=1)
            labels=model.fit_predict(features)
            explanations=explain_ml(model,features,labels)
            for t,label,explanation in zip(rows,labels,explanations):
                t['ml_explanation']=explanation
                if label<0:
                    top=[f['name'].lower() for f in explanation['features'] if f['delta']>1e-8][:2]
                    detail=('При замене отдельных признаков на типичные для файла оценка аномальности снизилась: '+', '.join(top)+'.'
                            if top else 'Модель выделила сочетание признаков; отдельные замены на типичные значения не выявили убедительного объяснения.')
                    add(t,'ml',detail)
            ml_status='Активен · Isolation Forest'
        except ImportError: ml_status='Недоступен: установите scikit-learn'
    elif use_ml: ml_status=f'Недостаточно строк для ML (нужно {ML_MIN_ROWS})'
    out=[]; by_id={}; hits=Counter(); breakdown_cache={}
    for t,feature_vector in zip(rows,features):
        groups=Counter()
        ordered_codes=sorted(t['signals'],key=lambda k:(-RULES[k][1],k))
        for code in ordered_codes:
            cat,weight,_=RULES[code];groups[cat]+=weight;hits[code]+=1
        signature=tuple(groups[c] for c in GROUPS)
        if signature in breakdown_cache:breakdown,capped=breakdown_cache[signature]
        else:
            breakdown=score_breakdown(groups)
            capped={c['id']:c['applied'] for c in breakdown['categories']}
            if len(breakdown_cache)<4096:breakdown_cache[signature]=(breakdown,capped)
        score=breakdown['score']
        # All active rules retained; concise explanations limited to three.
        public={k:t[k] for k in ('id','sender','recipient','amount','currency','geo','status','type')}
        public.update(amount_context=t['amount_context'],learning_features=feature_vector,time=t['dt'].isoformat(sep=' '),score=score,level=level(score),
                      reasons=[t['signals'][k] for k in ordered_codes[:3]] or ['Выраженных аномалий по доступным данным не обнаружено.'],
                      signals=ordered_codes,details={k:t['signals'][k] for k in ordered_codes},categories=capped,
                      related=sorted(t['links']),score_breakdown=breakdown,
                      ml_explanation=t.get('ml_explanation',{'status':'unavailable','note':ml_status}),
                      has_clock=t['has_clock'])
        out.append(public);by_id[t['id']]=public
        keep={k:t[k] for k in ('id','currency','amount','dt','geo','has_clock')}
        t.clear();t.update(keep)
    del edges,neighbors,amounts,ordered,features,breakdown_cache
    accounts=[]
    for a,ts in activity.items():
        ranked=sorted((by_id[t['id']] for t in ts),key=lambda x:-x['score'])
        score=ranked[0]['score']
        counts=Counter(k for t in ranked for k in t['signals'])
        codes=[k for k,_ in counts.most_common()]
        accounts.append({'id':a,'score':score,'level':level(score),'incoming':len(incoming.get(a,[])),
                         'outgoing':len(outgoing.get(a,[])),'count':len(ts),'signals':codes,
                         'reasons':ranked[0]['reasons'],'top_transaction_id':ranked[0]['id'],'categories':{c:max(t['categories'][c] for t in ranked) for c in GROUPS}})
    accounts.sort(key=lambda a:(-a['score'],a['id']))
    chains.sort(key=lambda c:(0 if c['kind']=='cycle' else 1 if c['kind']=='chain' else 2, -max(by_id[i]['score'] for i in c['ids']),c['start']))
    rule_list=[]
    for code,(cat,weight,name) in RULES.items():
        available=True;note=''
        if code=='geo' and ('geo' not in actual or not any(t['geo'] for t in rows)):
            available=False;note='Нет данных о регионе/стране получателя.'
        if code=='refund' and not ({'type','status'}&actual.keys()):
            available=False;note='Нет типа или статуса операции.'
        if code in {'night','burst','transit','mirror','cycle','refund'} and not any(t['has_clock'] for t in rows):
            available=False;note='В CSV указаны даты без времени суток.'
        if code=='ml' and not ml_status.startswith('Активен'):
            available=False;note=ml_status
        rule_list.append({'id':code,'category':cat,'name':name,'weight':weight,'hits':hits[code],
                          'available':available,'note':note,'custom':code in {'weekend','same_amount','refund','digits','geo','cycle','mirror','cluster','dormant','new_recipient'}})
    totals=defaultdict(float); days=Counter();weekdays=Counter()
    for t in rows: totals[t['currency']]+=t['amount'];days[t['dt'].date().isoformat()]+=1;weekdays[t['dt'].weekday()]+=1
    return {'dataset_id':dataset_id,'transactions':out,'accounts':accounts,'chains':chains,'rules':rule_list,'groups':GROUPS,'caps':CAPS,
            'mapping':actual,'ml_status':ml_status,
            'ml_config':{'requested':use_ml,'active':ml_status.startswith('Активен'),
                         'mode':ml_sensitivity,'mode_name':ML_MODE_NAMES[ml_sensitivity],
                         'contamination':contamination,'n_estimators':ML_ESTIMATORS,
                         'random_state':ML_SEED,'min_rows':ML_MIN_ROWS,'max_samples':'auto',
                         'features':[{'id':key,'name':name} for key,name in ML_FEATURES],
                         'feature_version':'personal_amount_v3',
                         'amount_profile':{'min_history':AMOUNT_PROFILE_MIN,'large_threshold':AMOUNT_LARGE_RATIO,
                                           'denominator_floor':AMOUNT_DENOMINATOR_FLOOR},
                         'flagged_count':hits['ml'],'max_points':RULES['ml'][1]},
            'stats':{'count':len(rows),'accounts':len(accounts),
            'totals':dict(totals),'levels':dict(Counter(t['level'] for t in out)),'high_accounts':sum(a['score']>=70 for a in accounts),
            'days':sorted(days.items()),'weekdays':[weekdays[i] for i in range(7)],'chains':len(chains),
            'from':global_start.date().isoformat(),'to':global_end.date().isoformat()},'notes':[
                'Ретроспективный анализ: часть признаков учитывает весь загруженный период.',
                'Сумма сравнивается с медианами строго предыдущих положительных исходящих переводов отправителя и входящих получателя в той же валюте (минимум 3). При двух профилях берётся большее отношение; при отсутствии обоих профилей сумма не добавляет баллы и её ML-отношение равно 1; общая медиана показывается только для контекста. Остальные признаки действуют.',
                'Risk Score — приоритет проверки, не вероятность мошенничества.',
                'Время берётся из CSV без пересчёта часового пояса. При смешанных часовых поясах предварительно приведите даты к единому локальному времени.',
                'Для строк без времени суток ночные и быстрые транзитные признаки неприменимы; ML использует технический час 00.',
                'Оценка счёта — максимальный Risk Score связанных операций.',
                'Хронология показывает ограниченную выборку связей (до 24 на операцию при наборе более 10 000 строк; до 100 иначе); цепочки ограничены 300 примерами. Все операции участвуют в подсчёте риска.']}

def demo_csv():
    rng=random.Random(27); buf=StringIO(); w=csv.writer(buf)
    w.writerow(['TRANSACTION_ID','SENDER_ACCOUNT','RECIPIENT_ACCOUNT','AMOUNT','TIMESTAMP','TRANSACTION_TYPE','STATUS','RECIPIENT_REGION','CURRENCY'])
    tx=[]
    def item(a,b,amount,dt,typ='transfer',status='completed',geo='Актобе'):tx.append((a,b,amount,dt.isoformat(sep=' '),typ,status,geo,'KZT'))
    start=datetime(2026,11,1,9)
    # Background transactions: spread across accounts, amounts, days.
    for i in range(950):
        a=f'A{rng.randint(1,120):03d}'; b=f'A{rng.randint(121,240):03d}'
        item(a,b,rng.randint(700,18500),start+timedelta(days=rng.randint(0,29),hours=rng.randint(0,10),minutes=rng.randint(0,59)))
    # Intentionally constructed, labeled synthetic patterns; not competition data.
    for d in (7,8,14,15,21,22):
        item('W001',f'W{d:03d}',12121,start.replace(hour=12)+timedelta(days=d-1))
    for i in range(6):item('S001',f'S{i+2:03d}',23232,datetime(2026,11,18,2,0)+timedelta(minutes=2*i))
    for i in range(4):item(f'C{i+1:03d}',f'C{(i+1)%4+1:03d}',150000-i*1000,datetime(2026,11,20,3,0)+timedelta(minutes=4*i))
    for i in range(4):item(f'P{i+1:03d}',f'P{i+2:03d}',98000-i*500,datetime(2026,11,22,1,0)+timedelta(minutes=3*i))
    item('M001','M002',49000,datetime(2026,11,23,10));item('M002','M001',48900,datetime(2026,11,23,10,20))
    item('R002','R001',34343,datetime(2026,11,24,15),'refund','refunded')
    item('R001','R003',34200,datetime(2026,11,24,15,5))
    for i in range(7):item('G001',f'G{i+2:03d}',3500,datetime(2026,11,2+i,13))
    for i,g in enumerate(('Алматы','Астана','Павлодар')):item('G001',f'GX{i:02d}',70000,datetime(2026,11,26,2,i),geo=g)
    for i in range(6):item(f'F{i+1:03d}','F900',19900,datetime(2026,11,27,9,i))
    item('F900','F901',119000,datetime(2026,11,27,9,20))
    for i in range(3):item('D001','D002',2200,datetime(2026,11,1+i,12))
    item('D001','D003',99000,datetime(2026,11,28,2))
    for a,b in [('K001','K002'),('K001','K003'),('K001','K004'),('K002','K003'),('K002','K004')]:
        item(a,b,6200,datetime(2026,11,21,12))
    while len(tx)<1000:
        i=len(tx);item('Z001',f'Z{i:03d}',rng.randint(800,3000),datetime(2026,11,29,14)+timedelta(minutes=i%60))
    assert len(tx)==1000, len(tx)
    tx.sort(key=lambda t:t[3])
    for i,t in enumerate(tx,1):w.writerow([f'T{i:06d}',*t])
    return buf.getvalue()

def results_csv(result):
    buf=StringIO(newline='');w=csv.writer(buf,lineterminator='\n')
    w.writerow(['TRANSACTION_ID','RISK_SCORE'])
    for t in result['transactions']:w.writerow([t['id'],t['score']])
    return buf.getvalue()
