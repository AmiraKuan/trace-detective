// Dependency-free template/render/export smoke check. Run: node tests/test_frontend.js
// This exercises the real HTML-generation functions in a mocked DOM, not a browser layout.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const results=JSON.parse(execFileSync('python',['-c','import json; from engine import analyze,demo_csv; print(json.dumps([analyze(demo_csv(),use_ml=True),analyze(demo_csv(),use_ml=False)],ensure_ascii=False))'],{cwd:root,encoding:'utf8',maxBuffer:20*1024*1024}));
const stub={addEventListener(){},classList:{add(){},remove(){},toggle(){}},textContent:''};
const context=vm.createContext({results,document:{querySelectorAll(){return []},querySelector(){return stub},addEventListener(){}},console});
const source=fs.readFileSync(path.join(root,'static','app.js'),'utf8').replace(/\nloadDemo\(\);\s*$/,'');
vm.runInContext(source,context);
const run=(code)=>vm.runInContext(code,context);
for (let i=0;i<2;i++){
 run(`data=results[${i}]; rulesMap=new Map(data.rules.map(r=>[r.id,r])); txMap=new Map(data.transactions.map(t=>[t.id,t])); sorted=[...data.transactions].sort((a,b)=>b.score-a.score);`);
 const modelHtml=run('modelPanel()');
 assert(modelHtml.includes('Чувствительность'));
 assert(modelHtml.includes('contamination'));
 assert(modelHtml.includes('8 числовых признаков Isolation Forest'));
 assert(modelHtml.includes('n_estimators'));
 assert(run('overview()').includes('Как рассчитывается риск?'));
 run('renderTransactions()');
 assert(stub.innerHTML.includes('Правила + ML'));
 assert(stub.innerHTML.includes('risk-components'));
 assert(run('modelSettingsLines().join(" ")').includes('contamination: 0.05'));
 for(const status of ['flagged','not_flagged','unavailable']){
  const selected=run(`data.transactions.find(t=>t.ml_explanation.status==='${status}')`);
  if(!selected)continue;
  context.chosen=selected.id;
  const html=run('selected=chosen; investigation()');
  assert(html.includes('Как рассчитан Risk Score'));
  assert(html.includes('Объяснение Isolation Forest'));
  assert(html.includes('Персональный профиль суммы'));
  assert(html.includes('Отправитель · исходящие'));
  assert(html.includes('Получатель · входящие'));
  assert(html.includes('Фактический вклад ML'));
  assert(html.includes('Итог из 100</small><b class="'+selected.level+'-text">'+selected.score+'</b>'));
  if(status==='flagged'){
   assert(html.includes('Все 8 признаков'));
   assert(html.includes('диагностика чувствительности'));
   for(const f of selected.ml_explanation.features)assert(html.includes(f.name));
  }else assert(html.includes(status==='not_flagged'?'Нет сигнала':'Не применён'));
  const report=run('explanationLines(txMap.get(chosen)).join("\\n")');
  assert(report.includes('итог: '+selected.score));
  assert(report.includes('Персональный профиль суммы:'));
  assert(report.includes('База сравнения:'));
  assert(report.includes('фактический вклад ML: +'+selected.score_breakdown.ml_effect));
 }
}
const html=fs.readFileSync(path.join(root,'static','index.html'),'utf8');
for(const mode of ['low','standard','high'])assert(html.includes('value="'+mode+'"'));
assert(source.includes('ml_sensitivity:'));
assert(source.includes('...currentSettings()'));
console.log('Frontend render/export checks passed (mock DOM).');
