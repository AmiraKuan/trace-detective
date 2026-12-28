"""WSGI app. Run locally with python app.py; on Render use gunicorn app:app."""
from pathlib import Path
from functools import lru_cache
from wsgiref.simple_server import make_server
from urllib.parse import parse_qs
import json, os
from engine import analyze, demo_csv, DataError

ROOT=Path(__file__).resolve().parent
STATIC=ROOT/'static'
MAX_BYTES=6*1024*1024

@lru_cache(maxsize=4)
def demo(use_ml=True,ml_sensitivity='standard'):
    return analyze(demo_csv(),use_ml=use_ml,ml_sensitivity=ml_sensitivity)

def app(environ,start_response):
    method=environ.get('REQUEST_METHOD','GET')
    path=environ.get('PATH_INFO','/')
    def response(body,content_type,status='200 OK',extra=()):
        if isinstance(body,str):body=body.encode('utf-8')
        start_response(status,[('Content-Type',content_type),('Content-Length',str(len(body))),
                              ('Cache-Control','no-store'),('X-Content-Type-Options','nosniff'),
                              ('Referrer-Policy','no-referrer'),('X-Frame-Options','DENY'),
                              ('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"),*extra])
        return [body]
    def js(obj,status='200 OK'):return response(json.dumps(obj,ensure_ascii=False,allow_nan=False),'application/json; charset=utf-8',status)
    try:
        if method=='GET' and path in ('/','/static/app.js','/static/style.css'):
            f={'/':'index.html','/static/app.js':'app.js','/static/style.css':'style.css'}[path]
            ct={'index.html':'text/html','app.js':'application/javascript','style.css':'text/css'}[f]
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
            data=json.loads(environ['wsgi.input'].read(length).decode('utf-8'))
            raw=data.get('csv')
            if not isinstance(raw,str):raise DataError('Ожидается CSV в текстовом виде.')
            return js(analyze(raw,data.get('mapping') or {},use_ml=bool(data.get('ml',True)),ml_sensitivity=data.get('ml_sensitivity','standard')))
        return js({'error':'Страница не найдена.'},'404 Not Found')
    except DataError as e:return js({'error':str(e),'headers':e.headers},'400 Bad Request')
    except (ValueError,TypeError,AttributeError,json.JSONDecodeError):return js({'error':'Некорректный запрос или данные.'},'400 Bad Request')
    except Exception:
        # Do not log uploaded records or personally identifying data.
        return js({'error':'Внутренняя ошибка анализа. Проверьте формат CSV и повторите.'},'500 Internal Server Error')

if __name__=='__main__':
    port=int(os.environ.get('PORT','8000'))
    print(f'TRACE Detective: http://localhost:{port}',flush=True)
    with make_server('0.0.0.0',port,app) as server:server.serve_forever()
