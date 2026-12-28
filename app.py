"""WSGI app. Run locally with python app.py; on Render use gunicorn app:app."""
from pathlib import Path
from functools import lru_cache
from wsgiref.simple_server import make_server
from urllib.parse import parse_qs
import json, os, csv, io, re, threading, zlib, hmac, base64, binascii, datetime
from engine import analyze, demo_csv, DataError, MAX_ROWS
from live_stream import demo_snapshot, merge_batch, analyze_snapshot

ROOT=Path(__file__).resolve().parent
STATIC=ROOT/'static'
MAX_BYTES=32*1024*1024
ANALYSIS_SLOT=threading.BoundedSemaphore(1)

@lru_cache(maxsize=1)
def demo(use_ml=True,ml_sensitivity='standard'):
    return analyze(demo_csv(),use_ml=use_ml,ml_sensitivity=ml_sensitivity)

def validate_private(raw):
    reader=csv.DictReader(io.StringIO(raw), strict=True)
    allowed={'id','sender','recipient','amount','time','type','status','geo','currency','created'}
    required={'id','sender','recipient','amount','time'}
    headers=reader.fieldnames or []
    if not required.issubset(headers) or not set(headers)<=allowed or len(set(headers))!=len(headers):
        raise DataError('Ожидается защищённый CSV, подготовленный браузером.')
    patterns={'id':r'TX_[0-9a-f]{32}','sender':r'ACC_[0-9a-f]{32}','recipient':r'ACC_[0-9a-f]{32}','geo':r'GEO_[0-9a-f]{32}','currency':r'[A-Z]{3}','type':r'(?:refund|other)','status':r'(?:refund|other)','amount':r'[0-9.,+\- \u00a0\u202f]+','time':r'[0-9TtZz:.,+\- /]+','created':r'[0-9TtZz:.,+\- /]+'}
    for i,row in enumerate(reader,1):
        if i>MAX_ROWS or None in row or any(v is None for v in row.values()):raise DataError('Некорректная структура защищённого CSV.')
        for k,v in row.items():
            if not v and k not in required:continue
            if len(v)>160 or not re.fullmatch(patterns[k],v):raise DataError('Недопустимое значение в защищённом CSV.')

class AnalysisResponse:
    """Batch JSON serialization keeps the peak RAM lower; releases slot on disconnect."""
    def __init__(self,result,gzip):
        self.result=result;self.gzip=gzip;self.closed=False
    def __iter__(self):
        encode=lambda obj:json.dumps(obj,ensure_ascii=False,allow_nan=False,separators=(',',':')).encode('utf-8')
        compressor=zlib.compressobj(wbits=31) if self.gzip else None
        def parts():
            yield b'{'
            for i,(k,v) in enumerate(self.result.items()):
                if i:yield b','
                yield encode(k)+b':'
                if isinstance(v,list):
                    yield b'['
                    for j,item in enumerate(v):
                        if j:yield b','
                        yield encode(item)
                    yield b']'
                else:yield encode(v)
            yield b'}'
        try:
            buf=bytearray()
            for part in parts():
                buf.extend(part)
                if len(buf)>=65536:
                    chunk=compressor.compress(buf) if compressor else bytes(buf)
                    if chunk:yield chunk
                    buf.clear()
            chunk=(compressor.compress(buf)+compressor.flush()) if compressor else bytes(buf)
            if chunk:yield chunk
        finally:self.close()
    def close(self):
        if not self.closed:
            self.closed=True;self.result=None;ANALYSIS_SLOT.release()

def app(environ,start_response):
    method=environ.get('REQUEST_METHOD','GET')
    path=environ.get('PATH_INFO','/')
    def response_headers(content_type,status='200 OK',extra=()):
        start_response(status,[('Content-Type',content_type),
                              ('Cache-Control','no-store'),('X-Content-Type-Options','nosniff'),
                              ('Referrer-Policy','no-referrer'),('Permissions-Policy','camera=(), microphone=(), geolocation=()'),('Cross-Origin-Resource-Policy','same-origin'),('Strict-Transport-Security','max-age=31536000'),('X-Frame-Options','DENY'),
                              ('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"),*extra])
    def response(body,content_type,status='200 OK',extra=()):
        if isinstance(body,str):body=body.encode('utf-8')
        response_headers(content_type,status,[('Content-Length',str(len(body))),*extra])
        return [body]
    def js(obj,status='200 OK'):return response(json.dumps(obj,ensure_ascii=False,allow_nan=False),'application/json; charset=utf-8',status)
    # Optional access gate for private pilot deployments. Public contest demo stays
    # accessible when no credentials are configured. Never log credentials or CSV.
    user=os.environ.get('ORBITRACE_ANALYST_USER','')
    password=os.environ.get('ORBITRACE_ANALYST_PASSWORD','')
    if path not in ('/health','/api/integrations/analyze') and (user or password):
        if not user or len(password)<16:
            return js({'error':'Доступ не настроен: проверьте конфигурацию.'},'503 Service Unavailable')
        auth=environ.get('HTTP_AUTHORIZATION','')
        try:
            supplied=base64.b64decode(auth[6:],validate=True) if auth.startswith('Basic ') else b''
        except (ValueError,binascii.Error):supplied=b''
        if not hmac.compare_digest(supplied,(user+':'+password).encode()):
            return response('Требуется вход аналитика.','text/plain; charset=utf-8','401 Unauthorized',
                            [('WWW-Authenticate','Basic realm="ORBITRACE", charset="UTF-8"')])
    if os.environ.get('ORBITRACE_AUDIT')=='1' and path in ('/api/analyze','/api/integrations/analyze'):
        # Metadata only: no request body, user identifiers, IPs or tokens.
        print(json.dumps({'timestamp':datetime.datetime.now(datetime.timezone.utc).isoformat(),
                          'event':'analysis_request','route':path,'method':method}),flush=True)
    try:
        if method=='GET' and path in ('/','/static/app.js','/static/style.css','/static/privacy.js','/static/live.js','/static/orbit-logo.svg'):
            f={'/':'index.html','/static/app.js':'app.js','/static/style.css':'style.css','/static/privacy.js':'privacy.js','/static/live.js':'live.js','/static/orbit-logo.svg':'orbit-logo.svg'}[path]
            ct={'index.html':'text/html','app.js':'application/javascript','privacy.js':'application/javascript','live.js':'application/javascript','style.css':'text/css','orbit-logo.svg':'image/svg+xml'}[f]
            return response((STATIC/f).read_bytes(),ct+'; charset=utf-8')
        if method=='GET' and path=='/health':return js({'ok':True})
        if method=='GET' and path=='/api/demo':
            query=parse_qs(environ.get('QUERY_STRING',''),keep_blank_values=True)
            ml=query.get('ml',['1'])[0]!='0'
            if not ANALYSIS_SLOT.acquire(blocking=False):return js({'error':'Сервер занят анализом. Повторите позже.'},'503 Service Unavailable')
            try:return js(demo(ml,query.get('ml_sensitivity',['standard'])[0]))
            finally:ANALYSIS_SLOT.release()
        if method=='GET' and path=='/api/live/demo':
            query=parse_qs(environ.get('QUERY_STRING',''),keep_blank_values=True)
            after=int(query.get('after',['0'])[0]);limit=int(query.get('limit',['3'])[0])
            ml_arg=query.get('ml',['1'])[0]
            if ml_arg not in ('0','1'):raise DataError('Некорректные настройки ML.')
            if not ANALYSIS_SLOT.acquire(blocking=False):return js({'error':'Сервер занят. Повторите через несколько секунд.'},'503 Service Unavailable')
            try:return js(demo_snapshot(after,limit,validate_private,ml_arg=='1',query.get('ml_sensitivity',['standard'])[0]))
            finally:ANALYSIS_SLOT.release()
        if method=='POST' and path=='/api/integrations/analyze':
            # Fail closed by default. Token belongs to an authorized server-side connector,
            # never the web UI or public repository.
            key=os.environ.get('TRACE_INTEGRATION_KEY','')
            if len(key)<32:return js({'error':'Интеграционный API не настроен.'},'503 Service Unavailable')
            auth=environ.get('HTTP_AUTHORIZATION','')
            if not hmac.compare_digest(auth.encode('utf-8'),('Bearer '+key).encode('utf-8')):
                return js({'error':'Требуется действительный токен.'},'401 Unauthorized')
            if environ.get('CONTENT_TYPE','').split(';')[0]!='application/json':return js({'error':'Ожидается JSON.'},'415 Unsupported Media Type')
            length=int(environ.get('CONTENT_LENGTH') or 0)
            if length<=0:return js({'error':'Пустой запрос.'},'400 Bad Request')
            if length>2*1024*1024:return js({'error':'Лимит интеграции: 2 МБ.'},'413 Payload Too Large')
            if not ANALYSIS_SLOT.acquire(blocking=False):return js({'error':'Сервер занят. Повторите позже.'},'503 Service Unavailable')
            try:
                payload=json.loads(environ['wsgi.input'].read(length).decode('utf-8'))
                if not isinstance(payload,dict) or not {'events'}<=payload.keys() or not payload.keys()<={'history','events','ml','ml_sensitivity'}:
                    raise DataError('Ожидается JSON history/events.')
                rows,new_ids,duplicates=merge_batch(payload.get('history',[]),payload['events'])
                result=analyze_snapshot(rows,validate_private,payload.get('ml',True),payload.get('ml_sensitivity','standard'))
                new=set(new_ids)
                # Return actual new-operation explanations, plus revised scores for
                # the whole supplied context. Caller retains history; TRACE does not.
                return js({'processed':result['stats']['count'],'accepted_new':len(new_ids),'duplicates':duplicates,
                           'transactions':[t for t in result['transactions'] if t['id'] in new],
                           'scores':[{'id':t['id'],'score':t['score'],'level':t['level']} for t in result['transactions']],
                           'ml_config':result['ml_config'],'ml_status':result['ml_status'],
                           'note':'Risk Score — приоритет проверки, не вероятность мошенничества.'})
            finally:ANALYSIS_SLOT.release()
        if method=='GET' and path=='/demo.csv':
            return response(demo_csv(),'text/csv; charset=utf-8',extra=[('Content-Disposition','attachment; filename="demo_transactions.csv"')])
        if method=='POST' and path=='/api/analyze':
            try: length=int(environ.get('CONTENT_LENGTH') or 0)
            except ValueError: return js({'error':'Не удалось определить размер файла.'},'400 Bad Request')
            if length<=0:return js({'error':'Файл пуст.'},'400 Bad Request')
            if length>MAX_BYTES:return js({'error':'Подготовленный запрос превышает 32 МБ.'},'413 Payload Too Large')
            if environ.get('CONTENT_TYPE','').split(';')[0] != 'application/json':return js({'error':'Ожидается JSON.'},'415 Unsupported Media Type')
            if not ANALYSIS_SLOT.acquire(blocking=False):
                return js({'error':'Сервер выполняет другой анализ. Повторите через несколько секунд.'},'503 Service Unavailable')
            try:
                data=json.loads(environ['wsgi.input'].read(length).decode('utf-8'))
                raw=data.get('csv')
                if not isinstance(raw,str):raise DataError('Ожидается CSV в текстовом виде.')
                validate_private(raw)
                demo.cache_clear()
                result=analyze(raw,{k:k for k in csv.reader(io.StringIO(raw)).__next__()},use_ml=bool(data.get('ml',True)),ml_sensitivity=data.get('ml_sensitivity','standard'))
                del data,raw
                gzip=any(v.strip()=='gzip' for v in environ.get('HTTP_ACCEPT_ENCODING','').split(','))
                response_headers('application/json; charset=utf-8',extra=[('Vary','Accept-Encoding')]+([('Content-Encoding','gzip')] if gzip else []))
                return AnalysisResponse(result,gzip)
            except BaseException:
                ANALYSIS_SLOT.release()
                raise
        return js({'error':'Страница не найдена.'},'404 Not Found')
    except DataError as e:return js({'error':str(e) if path not in ('/api/analyze','/api/integrations/analyze') else 'Проверьте формат, лимиты и значения защищённых данных.','headers':[]},'400 Bad Request')
    except (ValueError,TypeError,AttributeError,json.JSONDecodeError,csv.Error):return js({'error':'Некорректный запрос или данные.'},'400 Bad Request')
    except Exception:
        # Do not log uploaded records or personally identifying data.
        return js({'error':'Внутренняя ошибка анализа. Проверьте формат CSV и повторите.'},'500 Internal Server Error')

if __name__=='__main__':
    port=int(os.environ.get('PORT','8000'))
    print(f'ORBITRACE: http://localhost:{port}',flush=True)
    with make_server('0.0.0.0',port,app) as server:server.serve_forever()
