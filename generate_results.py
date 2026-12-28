"""Generate the exact two-column contest CSV from the organizers' file."""
import argparse, json
from pathlib import Path
from engine import analyze,results_csv,ML_SENSITIVITY
p=argparse.ArgumentParser()
p.add_argument('input',help='CSV организаторов')
p.add_argument('-o','--output',default='results.csv')
p.add_argument('--mapping',help='JSON with explicit field -> column mapping (if needed)')
p.add_argument('--no-ml',action='store_true')
p.add_argument('--ml-sensitivity',choices=ML_SENSITIVITY,default='standard',help='Режим ML: low (2%%), standard (5%%), high (10%%)')
a=p.parse_args()
r=analyze(Path(a.input).read_bytes(),json.loads(Path(a.mapping).read_text()) if a.mapping else None,not a.no_ml,ml_sensitivity=a.ml_sensitivity)
Path(a.output).write_text(results_csv(r),encoding='utf-8')
print(f"{a.output}: {r['stats']['count']} операций; {r['stats']['levels'].get('high',0)} с высоким риском.")
if r['stats']['count']!=1000:print('ВНИМАНИЕ: по кейсу конкурсный файл должен содержать ровно 1000 операций.')
print(f"ML: {r['ml_status']}; режим {r['ml_config']['mode']}; отмечено {r['ml_config']['flagged_count']} операций.")
if r['ml_config']['active'] and a.ml_sensitivity!='standard':print('ВНИМАНИЕ: выбран нестандартный режим ML; укажите его в описании результата.')
print('Собственные признаки и примеры:')
for rule in r['rules']:
    if rule['custom'] and rule['hits']:
        sample=next(t for t in r['transactions'] if rule['id'] in t['signals'])
        print(rule['name'],rule['hits'],sample['id'],sample['details'][rule['id']])
