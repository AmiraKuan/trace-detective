"""Generate the exact two-column contest CSV from the organizers' file."""
import argparse, json
from pathlib import Path
from engine import analyze,results_csv
p=argparse.ArgumentParser()
p.add_argument('input',help='CSV организаторов')
p.add_argument('-o','--output',default='results.csv')
p.add_argument('--mapping',help='JSON with explicit field -> column mapping (if needed)')
p.add_argument('--no-ml',action='store_true')
a=p.parse_args()
r=analyze(Path(a.input).read_bytes(),json.loads(Path(a.mapping).read_text()) if a.mapping else None,not a.no_ml)
Path(a.output).write_text(results_csv(r),encoding='utf-8')
print(f"{a.output}: {r['stats']['count']} операций; {r['stats']['levels'].get('high',0)} с высоким риском.")
if r['stats']['count']!=1000:print('ВНИМАНИЕ: по кейсу конкурсный файл должен содержать ровно 1000 операций.')
print('Собственные признаки и примеры:')
for rule in r['rules']:
    if rule['custom'] and rule['hits']:
        sample=next(t for t in r['transactions'] if rule['id'] in t['signals'])
        print(rule['name'],rule['hits'],sample['id'],sample['details'][rule['id']])
