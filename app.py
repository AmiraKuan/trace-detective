"""WSGI app. Run locally with python app.py; on Render use gunicorn app:app."""
from pathlib import Path
from functools import lru_cache
from wsgiref.simple_server import make_server
from urllib.parse import parse_qs
import json, os, csv, io, re
from engine import analyze, demo_csv, DataError

ROOT=Path(__file__).resolve().parent
STATIC=ROOT/'static'
MAX_BYTES=6*1024*1024

@lru_cache(maxsize=4)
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
        if i>10000 or None in row or any(v is None for v in row.values()):raise DataError('Некорректная структура защищённого CSV.')
        for k,v in row.items():
            if not v and k not in required:continue
            if len(v)>160 or not re.fullmatch(patterns[k],v):raise DataError('Недопустимое значение в защищённом CSV.')

def app(environ,start_response):
    method=environ.get('REQUEST_METHOD','GET')
    path=environ.get('PATH_INFO','/')
    def response(body,content_type,status='200 OK',extra=()):
        if isinstance(body,str):body=body.encode('utf-8')
        start_response(status,[('Content-Type',content_type),('Content-Length',str(len(body))),
                              ('Cache-Control','no-store'),('X-Content-Type-Options','nosniff'),
                              ('Referrer-Policy','no-referrer'),('Permissions-Policy','camera=(), microphone=(), geolocation=()'),('Cross-Origin-Resource-Policy','same-origin'),('Strict-Transport-Security','max-age=31536000'),('X-Frame-Options','DENY'),
                              ('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"),*extra])
        return [body]
    def js(obj,status='200 OK'):return response(json.dumps(obj,ensure_ascii=False,allow_nan=False),'application/json; charset=utf-8',status)
    try:
        if method=='GET' and path in ('/','/static/app.js','/static/style.css','/static/privacy.js'):
            f={'/':'index.html','/static/app.js':'app.js','/static/style.css':'style.css','/static/privacy.js':'privacy.js'}[path]
            ct={'index.html':'text/html','app.js':'application/javascript','privacy.js':'application/javascript','style.css':'text/css'}[f]
            return response((STATIC/f).read_bytes(),ct+'; charset=utf-8')
        if method=='GET' and path=='/health':return js({'ok':True})
        if method=='GET' and path=='/api/demo':
            query=parse_qs(environ.get('QUERY_STRING',''),keep_blank_values=True)
            ml=query.get('ml',['1'])[0]!='0'
            return js(demo(ml,query.get('ml_sensitivity',['standard'])[0]))
        if method=='GET' and path=='/demo.csv':
            return response(demo_csv(),'text/csv; charset=utf-8',extra=[('Content-Disposition','attachment; filename="demo_transactions.csv"')])
        if method=='POST' and path=='/api/analyze':
            try: length=int(environ.get('CONTENT_LENGTH') or 0)
            except ValueError: return js({'error':'Не удалось определить размер файла.'},'400 Bad Request')
            if length<=0:return js({'error':'Файл пуст.'},'400 Bad Request')
            if length>MAX_BYTES:return js({'error':'Размер файла превышает 6 МБ.'},'413 Payload Too Large')
            if environ.get('CONTENT_TYPE','').split(';')[0] != 'application/json':return js({'error':'Ожидается JSON.'},'415 Unsupported Media Type')
            data=json.loads(environ['wsgi.input'].read(length).decode('utf-8'))
            raw=data.get('csv')
            if not isinstance(raw,str):raise DataError('Ожидается CSV в текстовом виде.')
            validate_private(raw)
            return js(analyze(raw,{k:k for k in csv.reader(io.StringIO(raw)).__next__()},use_ml=bool(data.get('ml',True)),ml_sensitivity=data.get('ml_sensitivity','standard')))
        return js({'error':'Страница не найдена.'},'404 Not Found')
    except DataError as e:return js({'error':str(e) if path!='/api/analyze' else 'Проверьте формат и значения защищённого CSV.','headers':[]},'400 Bad Request')
    except (ValueError,TypeError,AttributeError,json.JSONDecodeError,csv.Error):return js({'error':'Некорректный запрос или данные.'},'400 Bad Request')
    except Exception:
        # Do not log uploaded records or personally identifying data.
        return js({'error':'Внутренняя ошибка анализа. Проверьте формат CSV и повторите.'},'500 Internal Server Error')

if __name__=='__main__':
    port=int(os.environ.get('PORT','8000'))
    print(f'TRACE Detective: http://localhost:{port}',flush=True)
    with make_server('0.0.0.0',port,app) as server:server.serve_forever()
