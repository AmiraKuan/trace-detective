'use strict';
const $=s=>document.querySelector(s);
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const nfmt=x=>Number(x).toLocaleString('ru-RU',{maximumFractionDigits:2});
const cash=(x,c='KZT')=>nfmt(x)+' '+(c==='KZT'?'₸':esc(c));
const icons={
 dashboard:'<rect x="3" y="3" width="7" height="8" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="3" y="15" width="7" height="6" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/>',
 transactions:'<path d="M4 7h16m-4-4 4 4-4 4M20 17H4m4-4-4 4 4 4"/>',
 accounts:'<circle cx="9" cy="7" r="3"/><path d="M2 20v-2a7 7 0 0 1 14 0v2m1-15a3 3 0 0 1 0 6m1 3a5 5 0 0 1 4 5v1"/>',
 investigation:'<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6M8 10h4m-2-2v4"/>',
 network:'<circle cx="12" cy="5" r="3"/><circle cx="5" cy="19" r="3"/><circle cx="19" cy="19" r="3"/><path d="M10.5 8 6.5 16m7-8 4 8M8 19h8"/>',
 reports:'<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h8m-8 4h6"/>',
 upload:'<path d="M12 16V3m-5 5 5-5 5 5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
 download:'<path d="M12 3v13m-5-5 5 5 5-5M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>',
 file:'<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h8m-8 4h8"/>',
 warning:'<path d="m12 3 10 18H2zM12 9v4m0 4h.01"/>',
 info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
 shield:'<path d="m12 3 8 3v5c0 5-3 8-8 10-5-2-8-5-8-10V6zM8 12l3 3 5-6"/>',
 money:'<rect x="2" y="5" width="20" height="14" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M6 12h.01M18 12h.01"/>',
 arrow:'<path d="M4 12h16m-6-6 6 6-6 6"/>',
 filter:'<path d="M4 6h16M7 12h10m-7 6h4"/>',
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'
};
const icon=k=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(icons[k]||icons.info)+'</svg>';
const sym=k=>'<span class="navicon">'+icon(k)+'</span>';
document.querySelectorAll('[data-icon]').forEach(e=>e.innerHTML=icon(e.dataset.icon));
const titles={overview:'Обзор',live:'Live Monitoring',transactions:'Транзакции',accounts:'Счета',investigation:'Расследования',network:'Граф связей',reports:'Правила и экспорт',quality:'Качество модели'};
const labels={high:'Высокий',medium:'Средний',low:'Низкий'};
const chainLabels={cycle:'Замкнутый цикл',chain:'Цепочка посредников',transit:'Транзитная связь',refund:'После возврата'};
let data=null, txMap=new Map, accountMap=new Map, rulesMap=new Map, sorted=[], sourceName='Демо-данные', isDemo=true;
let page='overview', selected='', graphCenter='', depth=2, chainIndex=-1, zoom=1, graphOffset=[0,0], reviewRecords=new Map(), reviewAudit=[], reviewStorageOK=true, feedbackModel=null;
let filters={txSearch:'',risk:'all',rule:'all',sort:'score',txPage:1,accSearch:'',accRisk:'all',accPage:1,queueSearch:'',queuePage:1,review:'all',queueReview:'pending'};
const pageSize=20;
let originalIds=new Map();
let pendingFiles=[],batchSummary=null,busy=false,readVersion=0;
const risk=(score,lv)=>'<span class="risknum '+lv+'">'+score+'</span><span class="muted">/100</span>';
const tag=(lv)=>'<span class="tag '+lv+'"><span class="color-dot '+lv+'"></span>'+labels[lv]+'</span>';
const bar=(score,lv)=>'<div class="riskbar"><span class="'+lv+'" style="width:'+score+'%"></span></div>';
const btn=(name,action,id='',style='secondary')=>'<button class="button '+style+'" data-action="'+action+'" data-id="'+esc(id)+'">'+name+'</button>';
const accountChip=id=>'<button class="account-chip text-button" data-action="graph" data-id="'+esc(id)+'">'+esc(id)+'</button>';
const header=(title,description,actions='')=>'<section class="page-head"><div><h1>'+title+'</h1><p class="muted">'+description+'</p></div><div class="head-actions">'+actions+'</div></section>';
const notice=(txt)=>'<div class="notice">'+sym('info')+'<span>'+txt+'</span></div>';
const dlBtn=()=>btn(sym('download')+' results.csv','export','','primary');
function toast(msg){const el=$('#toast');el.textContent=msg;el.classList.add('show');clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.remove('show'),3500)}
function setData(result,name,demo,targetPage='overview'){
 data=result;reviewAudit=[];validationLabels=new Map();validationName="";sourceName=name;isDemo=demo;if(demo)batchSummary=null;
 txMap=new Map(data.transactions.map(t=>[t.id,t]));accountMap=new Map(data.accounts.map(a=>[a.id,a]));
 rulesMap=new Map(data.rules.map(r=>[r.id,r]));sorted=[...data.transactions].sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id));
 selected=sorted[0]?.id||'';graphCenter=data.accounts[0]?.id||'';chainIndex=-1;loadReviews();feedbackModel=null;zoom=1;graphOffset=[0,0];
 filters={txSearch:'',risk:'all',rule:'all',sort:'score',txPage:1,accSearch:'',accRisk:'all',accPage:1,queueSearch:'',queuePage:1,review:'all',queueReview:'pending'};
 $('#source').innerHTML='<span class="status-dot"></span> '+esc(name);$('#source').classList.toggle('real',!demo);
 $('#source').title=name;$('#risk-count').textContent=data.stats.levels.high||0;
 navigate(targetPage);
}
async function api(url,options){
 const response=await fetch(url,options);const result=await response.json();
 if(!response.ok){const e=new Error(result.error||'Ошибка запроса');e.headers=result.headers||[];throw e}
 return result;
}
const sensitivityHelp={
 low:'Низкая чувствительность: модель ориентируется примерно на 2% наиболее необычных операций.',
 standard:'Стандартная настройка для воспроизводимого конкурсного анализа: около 5% наиболее необычных операций.',
 high:'Высокая чувствительность: модель ориентируется примерно на 10% наиболее необычных операций; очередь проверки может увеличиться.'
};
function updateSensitivity(){
 const mode=$('#ml-sensitivity');
 mode.disabled=!$('#ml').checked;
 $('#sensitivity-help').textContent=mode.disabled?'ML отключён: Risk Score рассчитывается только по правилам.':sensitivityHelp[mode.value]+' Фактическая доля может отличаться при совпадении оценок. Веса правил не меняются.';
}
function currentSettings(){return {ml:$('#ml').checked,ml_sensitivity:$('#ml-sensitivity').value}}
async function loadDemo(){
 if(busy)return;if(typeof liveStop==='function')liveStop(false);busy=true;originalIds.clear();
 $('#main').innerHTML='<div class="loading"><div class="spinner"></div>Анализируем демонстрационные данные…</div>';
 try{const settings=currentSettings();const result=await api('/api/demo?ml='+(settings.ml?'1':'0')+'&ml_sensitivity='+encodeURIComponent(settings.ml_sensitivity));const wasLive=page==='live';setData(result,'Демо-данные',true,wasLive?'live':'overview')}
 catch(e){if(page==='live'&&typeof renderLive==='function')renderLive();else $('#main').innerHTML='<div class="card"><h2>Ошибка запуска</h2><p class="error">'+esc(e.message)+'</p>'+btn('Повторить','demo')+'</div>'}
 finally{busy=false;}
}
function navigate(p){
 if(!titles[p])p='overview';if(page==='live'&&p!=='live'&&typeof liveStop==='function')liveStop(false);page=p;
 if(location.hash!=='#'+p)history.replaceState(null,'','#'+p);
 document.querySelectorAll('#nav button').forEach(b=>{b.classList.toggle('active',b.dataset.page===p);if(b.dataset.page===p)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')});
 $('#breadcrumb').textContent=titles[p];$('#sidebar').classList.remove('open');
 const displaySource=p==='live'?'Симуляция · не банк':sourceName;$('#source').innerHTML='<span class="status-dot"></span> '+esc(displaySource);$('#source').title=displaySource;$('#source').classList.toggle('real',p!=='live'&&!isDemo);
 render();window.scrollTo(0,0)
}
function render(){if(page==='live'&&typeof renderLive==='function'){renderLive();return}if(!data)return; const views={overview,transactions,accounts,investigation,network,reports,quality};$('#main').innerHTML=views[page]();if(page==='transactions')renderTransactions();if(page==='accounts')renderAccounts();if(page==='network')renderGraph();if(page==='investigation')renderQueue()}
function metric(title,value,ico,cls='',sub=''){return '<div class="card metric '+cls+'"><div class="metric-icon">'+sym(ico)+'</div><strong>'+value+'</strong><small>'+title+'</small>'+(sub?'<span class="corner">'+sub+'</span>':'')+'</div>'}
function donut(){
 const total=data.stats.count, levels=data.stats.levels;let offset=0;
 const circles=['low','medium','high'].map(l=>{let length=(levels[l]||0)/total*100,old=offset;offset+=length;return '<circle cx="60" cy="60" r="46" fill="none" stroke="var(--'+({low:'green',medium:'yellow',high:'red'}[l])+')" stroke-width="15" pathLength="100" stroke-dasharray="'+length+' '+(100-length)+'" stroke-dashoffset="'+(-old)+'" transform="rotate(-90 60 60)"/>'}).join('');
 return '<div class="donut-wrap"><div class="donut"><svg viewBox="0 0 120 120" aria-label="Распределение риска"><circle cx="60" cy="60" r="46" fill="none" stroke="#29364a" stroke-width="15"/>'+circles+'</svg><div class="donut-center"><b>'+nfmt(total)+'</b><small>операций</small></div></div><div class="legend">'+['high','medium','low'].map(l=>'<div class="legend-row"><span class="color-dot '+l+'"></span>'+labels[l]+' риск<b>'+nfmt(levels[l]||0)+'</b></div>').join('')+'</div></div>'
}
function activityChart(){
 const days=data.stats.days, max=Math.max(1,...days.map(d=>d[1])), W=520,H=185,left=38,top=10,right=10,bottom=25;
 const grouped=[];let stride=Math.max(1,Math.ceil(days.length/50));
 for(let i=0;i<days.length;i+=stride)grouped.push([days[i][0],days.slice(i,i+stride).reduce((s,v)=>s+v[1],0)]);
 const mx=Math.max(1,...grouped.map(x=>x[1])), step=(W-left-right)/grouped.length;
 let svg=[0,.25,.5,.75,1].map(v=>{let y=H-bottom-v*(H-top-bottom);return '<line x1="'+left+'" x2="'+(W-right)+'" y1="'+y+'" y2="'+y+'" stroke="#303a50" stroke-dasharray="3 5"/><text x="0" y="'+(y+4)+'">'+Math.round(mx*v)+'</text>'}).join('');
 svg+=grouped.map(([d,v],i)=>{const h=v/mx*(H-top-bottom),x=left+i*step+step*.15;return '<rect x="'+x+'" y="'+(H-bottom-h)+'" width="'+Math.max(1,step*.7)+'" height="'+h+'" rx="2" fill="#8e79f4"><title>'+esc(d)+': '+v+' операций</title></rect>'+(i===0||i===grouped.length-1||i%Math.ceil(grouped.length/5)===0?'<text x="'+(x+step*.35)+'" y="'+(H-4)+'" text-anchor="middle">'+esc(d.slice(5).replace('-','.'))+'</text>':'')}).join('');
 return '<svg class="chart" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="Количество операций по датам">'+svg+'</svg>';
}
function topRules(){let rs=[...data.rules].filter(r=>r.hits>0).sort((a,b)=>b.hits-a.hits).slice(0,5);let max=rs[0]?.hits||1;return rs.map(r=>'<div class="ruleline"><div><button class="text-button" data-action="rule" data-id="'+esc(r.id)+'">'+esc(r.name)+'</button><div class="rule-progress"><span style="width:'+r.hits/max*100+'%"></span></div></div><b>'+r.hits+'</b></div>').join('')||'<p class="muted">Признаки не обнаружены.</p>'}
function overview(){
 const st=data.stats,total=Object.entries(st.totals).map(([c,v])=>cash(v,c)).join(' · ');
 return header('Обзор операций','Период наблюдения: '+esc(st.from)+' — '+esc(st.to),dlBtn())+
 (isDemo?notice(sourceName.startsWith('Live Monitoring')?'Синтетический снимок Live Monitoring: история и полученные события. Не для сдачи на конкурс.':'Демонстрационный набор: 1000 искусственных транзакций. Для конкурса загрузите файл организаторов.'):notice('Анализ завершён: <b>'+esc(sourceName)+'</b>.'+(batchSummary?' Файлов: '+batchSummary.files+' · исходных строк: '+nfmt(batchSummary.total)+' · удалено совпадающих дублей: '+nfmt(batchSummary.duplicates)+'.':'')+' Риск — приоритет ручной проверки, а не вердикт о мошенничестве.'))+
 '<div class="model-strip"><div><b>Модель риска</b><span>'+esc(data.ml_status)+(data.ml_config.active?' · '+esc(data.ml_config.mode_name)+' чувствительность · '+data.ml_config.flagged_count+' ML-сигналов':'')+'</span></div>'+btn('Как рассчитывается риск?','page','reports','ghost')+btn('Проверить качество','page','quality','ghost')+'</div>'+
 '<div class="grid4">'+metric('Всего транзакций',nfmt(st.count),'transactions')+metric('Счетов',nfmt(st.accounts),'accounts')+metric('Общая сумма',total,'money')+metric('Высокий риск',nfmt(st.levels.high||0),'warning','red',nfmt((st.levels.high||0)/st.count*100)+'%')+'</div>'+
 '<div class="grid-main"><section class="card"><div class="card-head"><div><h2>Активность операций</h2><p class="muted">Количество переводов за период</p></div>'+sym('clock')+'</div>'+activityChart()+'</section><section class="card"><div class="card-head"><div><h2>Уровни риска</h2><p class="muted">Распределение всех операций</p></div></div>'+donut()+'</section></div>'+
 '<div class="grid-main"><div class="card"><div class="card-head"><div><h2>Требуют внимания</h2><p class="muted">Приоритетные операции</p></div>'+btn('Все операции '+sym('arrow'),'page','transactions','ghost')+'</div>'+
 sorted.slice(0,5).map(t=>'<div class="list-row"><span class="color-dot '+t.level+'"></span><div class="grow"><b>'+esc(t.id)+' <small>'+esc(t.sender)+' → '+esc(t.recipient)+'</small></b><small>'+esc(t.reasons[0])+'</small></div><div class="nowrap">'+risk(t.score,t.level)+'</div>'+btn('Открыть','investigate',t.id,'ghost')+'</div>').join('')+
 '</div><div class="stack"><div class="card"><div class="card-head"><h2>Частые сигналы</h2>'+btn('Все правила','page','reports','ghost')+'</div>'+topRules()+'</div><div class="card"><div class="split"><div><h3>Сеть и цепочки</h3><p class="muted">'+st.high_accounts+' счетов высокого риска · '+st.chains+' найденных связей</p></div>'+btn('Граф','page','network','ghost')+'</div></div></div></div>';
}
function riskSelect(id,value){return '<select class="field" id="'+id+'" aria-label="Фильтр риска"><option value="all">Все уровни</option>'+Object.keys(labels).map(k=>'<option value="'+k+'" '+(value===k?'selected':'')+'>'+labels[k]+' риск</option>').join('')+'</select>'}
function transactions(){
 return header('Транзакции','Поиск, фильтрация и проверка каждой операции.',dlBtn())+
 '<section class="card table-card"><div class="table-header"><div class="filters"><input class="field search" id="tx-search" placeholder="ID (в т.ч. исходный), счёт" value="'+esc(filters.txSearch)+'" aria-label="Поиск транзакций">'+riskSelect('tx-risk',filters.risk)+reviewFilter('tx-review',filters.review)+
 '<select class="field" id="tx-rule" aria-label="Признак"><option value="all">Все признаки</option>'+data.rules.map(r=>'<option value="'+r.id+'" '+(filters.rule===r.id?'selected':'')+'>'+esc(r.name)+'</option>').join('')+'</select><select class="field" id="tx-sort" aria-label="Сортировка"><option value="score">Риск ↓</option><option value="scoreAsc" '+(filters.sort==='scoreAsc'?'selected':'')+'>Риск ↑</option><option value="time" '+(filters.sort==='time'?'selected':'')+'>Новые сначала</option><option value="amount" '+(filters.sort==='amount'?'selected':'')+'>Сумма ↓</option></select></div></div><div id="tx-table"></div></section>'
}
function pagination(total,current,type){return '<div class="table-footer"><span class="muted">Показано '+(total?((current-1)*pageSize+1)+'–'+Math.min(current*pageSize,total):'0')+' из '+total+'</span><div class="pagination"><button class="button ghost compact" data-action="'+type+'-prev" '+(current<=1?'disabled':'')+'>←</button><span>'+current+' / '+Math.max(1,Math.ceil(total/pageSize))+'</span><button class="button ghost compact" data-action="'+type+'-next" '+(current*pageSize>=total?'disabled':'')+'>→</button></div></div>'}
function renderTransactions(){
 let q=filters.txSearch.toLowerCase(),arr=sorted.filter(t=>(filters.risk==='all'||t.level===filters.risk)&&(filters.rule==='all'||t.signals.includes(filters.rule))&&reviewMatches(t,filters.review)&&[t.id,t.sender,t.recipient,t.geo,originalIds.get(t.id)||''].some(x=>x.toLowerCase().includes(q)));
 if(filters.sort==='scoreAsc')arr.sort((a,b)=>a.score-b.score);if(filters.sort==='time')arr.sort((a,b)=>b.time.localeCompare(a.time));if(filters.sort==='amount')arr.sort((a,b)=>b.amount-a.amount);
 filters.txPage=Math.min(filters.txPage,Math.max(1,Math.ceil(arr.length/pageSize)));
 $('#tx-table').innerHTML='<div class="table-scroll"><table><thead><tr><th>ID / время</th><th>Отправитель</th><th>Получатель</th><th>Сумма</th><th>Риск</th><th>Правила + ML</th><th>Причины</th><th>Решение</th><th></th></tr></thead><tbody>'+
 arr.slice((filters.txPage-1)*pageSize,filters.txPage*pageSize).map(t=>'<tr><td class="id">'+esc(t.id)+'<br><small>'+esc(t.time)+'</small></td><td>'+accountChip(t.sender)+'</td><td>'+accountChip(t.recipient)+'</td><td class="amount">'+cash(t.amount,t.currency)+'</td><td>'+risk(t.score,t.level)+bar(t.score,t.level)+'</td><td class="risk-components"><b>'+t.score_breakdown.rules_only+'</b> <span class="ml-points">+'+t.score_breakdown.ml_effect+'</span><small>'+ (t.ml_explanation.status==='flagged'?'ML-аномалия':t.ml_explanation.status==='unavailable'?'ML не применён':'Нет ML-сигнала')+'</small></td><td class="reasons">'+esc(t.reasons[0])+(t.amount_context?.confidence==='insufficient'?'<br><span class="tag off">Мало истории суммы</span>':'')+(t.reasons.length>1?' <small>+'+(t.reasons.length-1)+'</small>':'')+'</td><td>'+reviewBadge(t.id)+'</td><td>'+btn('Подробнее','investigate',t.id,'ghost')+'</td></tr>').join('')+
 '</tbody></table>'+(!arr.length?'<div class="empty">Нет операций по заданным фильтрам.</div>':'')+'</div>'+pagination(arr.length,filters.txPage,'tx');
}
function accounts(){
 return header('Счета','Риск счёта отражает наиболее рискованную связанную операцию.',btn(sym('network')+' Граф','page','network','primary'))+
 '<section class="card table-card"><div class="table-header"><div class="filters"><input class="field search" id="acc-search" placeholder="Идентификатор счёта" value="'+esc(filters.accSearch)+'" aria-label="Поиск счёта">'+riskSelect('acc-risk',filters.accRisk)+'</div></div><div id="acc-table"></div></section>';
}
function renderAccounts(){
 let arr=data.accounts.filter(a=>a.id.toLowerCase().includes(filters.accSearch.toLowerCase())&&(filters.accRisk==='all'||a.level===filters.accRisk));filters.accPage=Math.min(filters.accPage,Math.max(1,Math.ceil(arr.length/pageSize)));
 $('#acc-table').innerHTML='<div class="table-scroll"><table><thead><tr><th>Счёт</th><th>Входящие</th><th>Исходящие</th><th>Риск</th><th>Причины оценки</th><th></th></tr></thead><tbody>'+
 arr.slice((filters.accPage-1)*pageSize,filters.accPage*pageSize).map(a=>'<tr><td class="id">'+accountChip(a.id)+'</td><td>'+a.incoming+'</td><td>'+a.outgoing+'</td><td>'+risk(a.score,a.level)+bar(a.score,a.level)+'</td><td class="reasons">'+a.reasons.map(esc).join('<br>')+'</td><td>'+btn('Связи','graph',a.id,'ghost')+'</td></tr>').join('')+'</tbody></table>'+(!arr.length?'<div class="empty">Счета не найдены.</div>':'')+'</div>'+pagination(arr.length,filters.accPage,'acc')
}
function categories(t){return Object.entries(t.categories).map(([k,v])=>'<div class="category-row"><span>'+esc(data.groups[k])+'</span><div class="riskbar"><span style="width:'+Math.min(100,v/data.caps[k]*100)+'%"></span></div><strong>'+v+'</strong></div>').join('')}
function relevant(t){
 const ids=new Set([t.id,...t.related]);data.chains.filter(c=>c.ids.includes(t.id)).forEach(c=>c.ids.forEach(id=>ids.add(id)));
 return [...ids].map(id=>txMap.get(id)).filter(Boolean).sort((a,b)=>a.time.localeCompare(b.time)||a.id.localeCompare(b.id))
}
function conclusion(t){
 let active=t.signals.map(k=>rulesMap.get(k)?.name).filter(Boolean);
 return active.length?'Обнаружены признаки: '+active.join('; ')+'. Рекомендуется проверить назначение операций и контекст счёта.':'По имеющимся полям выраженные признаки не обнаружены. Это не исключает риск.';
}
function scoreCalculation(t){
 const b=t.score_breakdown;
 if(!b)return '';
 const active=b.categories.filter(c=>c.raw>0);
 return '<section class="card explain-card"><div class="card-head"><div><h2>Как рассчитан Risk Score</h2><p class="muted">Проверяемый расчёт, а не вероятность мошенничества.</p></div></div>'+
 '<div class="score-equation"><div><small>До ограничений</small><b>'+b.raw+'</b></div><span aria-hidden="true">→</span><div><small>После лимитов категорий</small><b>'+b.subtotal+'</b></div><span aria-hidden="true">→</span><div class="equation-result"><small>Итог из 100</small><b class="'+t.level+'-text">'+b.score+'</b></div></div>'+
 (active.length?'<div class="table-scroll"><table class="explain-table"><thead><tr><th>Категория</th><th>Сумма</th><th>Лимит</th><th>Учтено</th></tr></thead><tbody>'+active.map(c=>'<tr><td>'+esc(data.groups[c.id])+'</td><td>'+c.raw+'</td><td>'+c.cap+'</td><td><b>'+c.applied+'</b></td></tr>').join('')+'</tbody></table></div>':'<p class="muted">Ни одно правило или ML-сигнал не добавило баллов.</p>')+
 '<p class="chart-note">Снято ограничениями: '+b.category_reduction+' по категориям и '+b.final_reduction+' из-за общего предела 100.</p>'+
 '<div class="ml-score-line"><span>Без ML: <b>'+b.rules_only+'/100</b></span><span>Фактический вклад ML: <b>+'+b.ml_effect+'</b></span></div></section>';
}
const weekdayNames=['Пн','Вт','Ср','Чт','Пт','Сб','Вс'];
function featureValue(f,value){
 if(f.id==='weekday')return weekdayNames[value]||String(value);
 if(f.id==='hour')return String(value).padStart(2,'0')+':00';
 if(f.id==='amount_ratio')return Number(value).toLocaleString('ru-RU',{maximumSignificantDigits:4})+'×';
 return nfmt(value);
}
function deltaText(delta){
 if(Math.abs(delta)<=1e-8)return '0';
 return (delta>0?'+':'−')+Math.abs(delta).toLocaleString('ru-RU',{maximumSignificantDigits:4});
}
const amountSourceLabels={sender:'Личный профиль отправителя (исходящие)',recipient:'Личный профиль получателя (входящие)',currency:'Недостаточно истории · общий ориентир',unavailable:'Нет положительных сумм для сравнения'};
function amountProfileRows(t){
 const a=t.amount_context;
 if(!a)return [];
 return [['Отправитель · исходящие',a.sender],['Получатель · входящие',a.recipient]];
}
function amountProfile(t){
 const a=t.amount_context;
 if(!a)return '';
 const personal=a.source==='sender'||a.source==='recipient',available=a.baseline!==null,flagged=t.signals.includes('large');
 return '<section class="card explain-card"><div class="card-head"><h2>Персональный профиль суммы</h2><span class="tag '+(flagged?'custom':personal?'good':'off')+'">'+(flagged?'Сработало правило суммы':personal?'Нет сигнала крупной суммы':'Недостаточно личной истории')+'</span></div>'+
 '<div class="table-scroll"><table class="explain-table"><thead><tr><th>Профиль</th><th>Предыдущие операции</th><th>Медиана</th><th>Сумма / база</th></tr></thead><tbody>'+
 amountProfileRows(t).map(([label,p])=>'<tr><td>'+esc(label)+'</td><td>'+nfmt(p.count)+'</td><td>'+(p.median===null?'Мало данных':cash(p.median,t.currency))+'</td><td>'+(p.ratio===null?'—':nfmt(p.ratio)+'×')+'</td></tr>').join('')+'</tbody></table></div>'+
 '<div class="ml-score-line"><span>База сравнения: <b>'+esc(amountSourceLabels[a.source])+'</b></span><span>Отношение для правила и ML: <b>'+(personal?nfmt(a.ratio)+'×':'1× (нейтрально)')+'</b></span></div>'+
 (available?'<p>Сумма операции: <b>'+cash(t.amount,t.currency)+'</b> · медиана: <b>'+cash(a.baseline,t.currency)+'</b> · порог правила: <b>'+a.large_threshold+'×</b>.</p>':'<p>Нет положительной базы: правило крупной суммы не применяется, для ML используется нейтральное отношение 1.</p>')+
 (!personal?'<p class="inline-notice">Недостаточно личной истории. Общая медиана — только справочная информация. При недостатке личной истории правило суммы не добавляет риск; ML использует нейтральное отношение 1. Другие сигналы продолжают действовать.</p>':'<p class="chart-note">Если известны оба профиля, используется большее отношение. Если известен один, берётся только он, без сравнения с общей медианой.</p>')+
 '<p class="chart-note">Только положительные операции строго раньше текущей в той же валюте; минимум '+a.min_history+' на направление. Знаменатель не ниже '+a.denominator_floor+'. Другие признаки риска продолжают действовать.</p></section>';
}
function amountProfileLines(t){
 const a=t.amount_context;
 if(!a)return [];
 return ['Персональный профиль суммы:',...amountProfileRows(t).map(([label,p])=>label+': '+p.count+' предыдущих; медиана '+(p.median===null?'недостаточно данных':p.median+' '+t.currency)+'; отношение '+(p.ratio===null?'—':p.ratio.toFixed(4)+'×')),
 'База сравнения: '+amountSourceLabels[a.source]+(a.baseline===null?'':'; '+a.baseline+' '+t.currency+'; отношение '+a.ratio.toFixed(4)+'×'),
 'Порог правила: '+a.large_threshold+'×; минимум истории: '+a.min_history+'; знаменатель не ниже '+a.denominator_floor+'. Сравнение по строго предыдущим положительным операциям той же валюты.',
 ...(a.source==='currency'?['Недостаточно личной истории: общая медиана за весь CSV — справочная; правило суммы отключено, отношение ML = 1.']:[]),
 ...(a.source==='unavailable'?['Нет положительной базы; правило не применяется, отношение ML = 1.']:[])];
}
function mlExplanation(t){
 const m=t.ml_explanation,b=t.score_breakdown;
 if(!m||!b)return '';
 const title='<section class="card explain-card"><div class="card-head"><h2>Объяснение Isolation Forest</h2><span class="tag '+(m.status==='flagged'?'custom':m.status==='not_flagged'?'good':'off')+'">'+(m.status==='flagged'?'Аномалия':m.status==='not_flagged'?'Нет сигнала':'Не применён')+'</span></div>';
 if(m.status==='unavailable')return title+'<p class="muted">'+esc(m.note)+'. ML не участвовал в оценке.</p></section>';
 const clockWarning=t.has_clock?'':'<p class="inline-notice">В строке нет времени суток: модель использует час 00 как техническое значение. Это не доказательство ночной операции.</p>';
 if(m.status==='not_flagged')return title+'<p>Модель не выделила эту операцию как статистическую аномалию в загруженной выборке. Остальные правила по-прежнему могут повысить риск.</p>'+clockWarning+'</section>';
 const top=m.features.filter(f=>f.delta>1e-8).slice(0,3);
 return title+'<p>Модель выделила нетипичную операцию. Мы повторно проверили её, заменяя по одному признаку на типичное значение из этого CSV (не меняя исходные данные).</p>'+
 '<div class="ml-score-line"><span>Номинальный ML-сигнал: <b>+'+rulesMap.get('ml').weight+'</b></span><span>Добавлено к итогу: <b>+'+b.ml_effect+'</b></span></div>'+
 (top.length?'<h3 class="explain-subtitle">Что сильнее всего влияло на аномальность при отдельных заменах</h3><div class="ml-top">'+top.map(f=>'<div class="ml-factor"><b>'+esc(f.name)+'</b><div><strong>'+esc(featureValue(f,f.observed))+'</strong><span> вместо '+esc(featureValue(f,f.reference))+'</span></div><small>При замене аномальность снизилась</small></div>').join('')+'</div>':'<p class="inline-notice">Ни одна отдельная замена заметно не уменьшила аномальность. Причина может быть в сочетании признаков; уверенно выделить один фактор нельзя.</p>')+
 '<details class="ml-details"><summary>Все '+m.features.length+' признаков и результаты проверки</summary><div class="table-scroll"><table class="explain-table ml-table"><thead><tr><th>Признак</th><th>Операция</th><th>Типичное</th><th>Изменение оценки модели</th></tr></thead><tbody>'+
 m.features.map(f=>'<tr><td>'+esc(f.name)+'</td><td>'+esc(featureValue(f,f.observed))+'</td><td>'+esc(featureValue(f,f.reference))+'</td><td class="'+(f.delta>1e-8?'positive-delta':'')+'">'+esc(deltaText(f.delta))+'<small>'+ (f.delta>1e-8?' менее необычно':f.delta< -1e-8?' более необычно':' без изменений')+'</small></td></tr>').join('')+
 '</tbody></table></div><p class="chart-note">Исходная оценка decision_function: '+Number(m.decision).toPrecision(6)+'. Положительное изменение означает, что вариант стал менее необычным. Типичное — наблюдаемая нижняя медиана признака по CSV; отношение суммы рассчитано по персональному профилю (или общей медиане при недостатке истории; см. карточку профиля). День недели и час являются отдельными числовыми признаками. Счётчики связей и операций рассчитаны за весь период файла.</p></details>'+
 clockWarning+'<p class="chart-note">Это диагностика чувствительности модели, не доказательство причинности. Признаки связаны между собой, изменения не складываются в Risk Score. Статистическая аномалия может быть законной операцией.</p></section>';
}
function explanationLines(t){
 const b=t.score_breakdown,m=t.ml_explanation;
 if(!b)return [];
 return [...amountProfileLines(t),'Расчёт Risk Score:',...b.categories.filter(c=>c.raw).map(c=>data.groups[c.id]+': '+c.raw+' (лимит '+c.cap+') → '+c.applied),
 'До ограничений: '+b.raw+'; после лимитов категорий: '+b.subtotal+'; итог: '+b.score,
 'Без ML: '+b.rules_only+'; фактический вклад ML: +'+b.ml_effect,
 'Isolation Forest: '+(m.status==='flagged'?'статистическая аномалия':m.status==='not_flagged'?'сигнал не обнаружен':m.note),
 ...(m.features||[]).map(f=>f.name+': '+featureValue(f,f.observed)+'; типичное '+featureValue(f,f.reference)+'; изменение оценки '+deltaText(f.delta)),
 ...(m.status==='flagged'?['Положительное изменение означает менее необычный вариант. Замены выполнены по одному признаку; изменения не складываются и не доказывают причины.']:[]),
 ...(!t.has_clock&&m.status!=='unavailable'?['Время суток отсутствует: час 00 в ML — техническое значение.']:[])];
}
// Human-in-the-loop: explicitly labelled operations, isolated per dataset.
const reviewNames={fraud:'Подтверждённый фрод',clear:'Ложная тревога',review:'На рассмотрении'};
const reviewKey=()=> 'trace-feedback-v1:'+data.dataset_id;
function loadReviews(){
 reviewRecords=new Map();reviewStorageOK=true;
 if(!isDemo)return;
 try{
  const raw=JSON.parse(localStorage.getItem(reviewKey())||'[]');
  if(Array.isArray(raw)) for(const r of raw){
   if(r&&txMap.has(r.id)&&Object.hasOwn(reviewNames,r.label)&&typeof r.at==='string'&&typeof r.note==='string')
    reviewRecords.set(r.id,{id:r.id,label:r.label,at:r.at,note:r.note.slice(0,300),score:Number.isFinite(r.score)?r.score:null,mode:typeof r.mode==='string'?r.mode:''});
  }
 }catch(e){reviewStorageOK=false}
}
function persistReviews(){
 if(!isDemo)return;
 try{if(reviewRecords.size)localStorage.setItem(reviewKey(),JSON.stringify([...reviewRecords.values()]));else localStorage.removeItem(reviewKey());reviewStorageOK=true}
 catch(e){reviewStorageOK=false}
}
function reviewLabel(id){return reviewNames[reviewRecords.get(id)?.label]||'Ожидает проверки'}
function reviewBadge(id){
 const r=reviewRecords.get(id);return r?'<span class="tag '+({fraud:'high',clear:'good',review:'medium'}[r.label])+'">'+reviewLabel(id)+'</span>':'<span class="tag off">Не проверено</span>';
}
function reviewCounts(){
 let fraud=0,clear=0,review=0;for(const r of reviewRecords.values()){if(r.label==='fraud')fraud++;else if(r.label==='clear')clear++;else if(r.label==='review')review++}
 return {fraud,clear,review,done:fraud+clear,pending:data.transactions.length-fraud-clear};
}
function reviewMatches(t,mode){
 const label=reviewRecords.get(t.id)?.label;
 return mode==='all'||(mode==='pending'&&label!=='fraud'&&label!=='clear')||label===mode;
}
function setReview(id,label,note=''){
 const t=txMap.get(id);if(!t)return false;
 if(label==='reset')reviewRecords.delete(id);
 else if(Object.hasOwn(reviewNames,label))reviewRecords.set(id,{id,label,note:String(note).trim().slice(0,300),at:new Date().toISOString(),score:t.score,mode:data.ml_config.active?data.ml_config.mode:'off'});
 else return false;
 reviewAudit.push({id,action:label,at:new Date().toISOString(),score:t.score});persistReviews();feedbackModel=null;return true;
}
// Separate supervised learning experiment, not an alteration of Isolation Forest.
// Standardized 8 inputs, balanced class weights, L2 regularization, fixed iterations.
function trainFeedbackModel(){
 const samples=[...reviewRecords.values()].filter(r=>r.label==='fraud'||r.label==='clear').map(r=>({id:r.id,x:txMap.get(r.id)?.learning_features,y:r.label==='fraud'?1:0})).filter(r=>Array.isArray(r.x)&&r.x.length===8&&r.x.every(Number.isFinite));
 const total=samples.length,pos=samples.filter(r=>r.y===1).length,neg=total-pos;
 if(pos<5||neg<5)return null;
 // Deterministic stratified holdout, never used to fit scaling or coefficients.
 const train=[],test=[];
 for(const y of [0,1]){const group=samples.filter(r=>r.y===y).sort((a,b)=>a.id.localeCompare(b.id));group.forEach((r,i)=>(i%4===0?test:train).push(r))}
 const n=train.length,pn=train.filter(r=>r.y===1).length,nn=n-pn;
 const mean=Array.from({length:8},(_,j)=>train.reduce((a,r)=>a+r.x[j],0)/n);
 const scale=mean.map((m,j)=>Math.sqrt(train.reduce((a,r)=>a+(r.x[j]-m)**2,0)/n)||1);
 const transform=x=>x.map((v,j)=>Math.max(-10,Math.min(10,(v-mean[j])/scale[j])));
 const rows=train.map(r=>({...r,z:[1,...transform(r.x)],weight:r.y?n/(2*pn):n/(2*nn)}));
 let w=Array(9).fill(0);
 const sigmoid=z=>1/(1+Math.exp(-Math.max(-40,Math.min(40,z))));
 for(let i=0;i<300;i++){
  const g=Array(9).fill(0);
  for(const r of rows){const p=sigmoid(w.reduce((a,v,j)=>a+v*r.z[j],0));for(let j=0;j<9;j++)g[j]+=r.weight*(p-r.y)*r.z[j]/n}
  w=w.map((v,j)=>v-.08*(g[j]+(j ? .08*v : 0)));
 }
 const predict=x=>{const z=[1,...transform(x)];return Math.round(100*sigmoid(w.reduce((a,v,j)=>a+v*z[j],0)))};
 const priority=(score,index)=>Math.max(score,Math.round(.65*score+.35*index));
 const baseline=confusion(test.map(r=>[txMap.get(r.id).score,r.y]),70);
 const adaptive=confusion(test.map(r=>[priority(txMap.get(r.id).score,predict(r.x)),r.y]),70);
 const eligible=pos>=12&&neg>=12&&adaptive.f1!==null&&baseline.f1!==null&&adaptive.f1>baseline.f1&&adaptive.fpr<=baseline.fpr;
 const scores=new Map();
 for(const t of data.transactions){if(['fraud','clear'].includes(reviewRecords.get(t.id)?.label)||!Array.isArray(t.learning_features))continue;scores.set(t.id,predict(t.learning_features))}
 return {scores,n:total,pos,neg,train:n,holdout:test.length,baseline,adaptive,eligible,active:false};
}
function queuePriority(t){const index=feedbackModel?.scores.get(t.id);return feedbackModel?.active&&index!==undefined?Math.max(t.score,Math.round(.65*t.score+.35*index)):t.score}
function reviewFilter(id,value){return '<select class="field" id="'+id+'" aria-label="Решение аналитика">'+[['all','Все решения'],['pending','Ожидают решения'],['fraud','Подтверждённый фрод'],['clear','Ложная тревога'],['review','На рассмотрении']].map(([k,n])=>'<option value="'+k+'" '+(k===value?'selected':'')+'>'+n+'</option>').join('')+'</select>'}
function reviewPanel(t){
 const r=reviewRecords.get(t.id),score=feedbackModel?.scores.get(t.id);
 return '<section class="card review-card"><div class="card-head"><div><h2>Решение аналитика</h2><p class="muted">Human-in-the-loop · '+esc(t.id)+'</p></div>'+reviewBadge(t.id)+'</div>'+
 '<label class="muted" for="review-note">Комментарий к решению (необязательно)</label><textarea class="field review-note" id="review-note" maxlength="300" rows="2" placeholder="Краткое обоснование без персональных данных">'+esc(r?.note||'')+'</textarea>'+
 '<div class="review-actions">'+btn('Подтвердить фрод','review-fraud',t.id,'review-danger')+btn('Ложная тревога','review-clear',t.id,'review-good')+btn('На рассмотрении','review-review',t.id,'secondary')+btn('Следующая непроверенная','review-next',t.id,'ghost')+(r?btn('Сбросить решение','review-reset',t.id,'ghost'):'')+'</div>'+
 (r?'<p class="chart-note">Обновлено: '+esc(new Date(r.at).toLocaleString('ru-RU'))+' · Risk Score на момент решения: '+esc(r.score)+'</p>':'')+
 (score!==undefined?'<p class="inline-notice">Экспериментальный индекс по обратной связи: <b>'+score+'/100</b>. Не является вероятностью мошенничества и не меняет Risk Score.</p>':'')+
 '<p class="chart-note">'+(!isDemo?'Решения только в памяти текущей сессии.':reviewStorageOK?'Решения локально сохраняются в браузере для этого набора.':'Локальное хранилище недоступно: решения только в текущей сессии, выгрузите разметку.')+' Только подтверждённый фрод и ложная тревога становятся метками обучения.</p></section>';
}
function feedbackPanel(){
 const c=reviewCounts(),ready=c.fraud>=5&&c.clear>=5;
 const top=feedbackModel?[...feedbackModel.scores].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,5):[];
 return '<section class="card feedback-panel section-gap"><div class="card-head"><div><h2>Обратная связь аналитика</h2><p class="muted">Разметка, проверка на отложенных метках и адаптивная очередь</p></div>'+btn('К расследованиям','page','investigation','ghost')+'</div>'+
 '<div class="review-stat-grid">'+[['Проверено',c.done],['Подтверждено',c.fraud],['Ложные тревоги',c.clear],['Без решения',c.pending]].map(([n,v])=>'<div><small>'+n+'</small><b>'+v+'</b></div>').join('')+'</div>'+
 '<p class="chart-note">На рассмотрении: '+c.review+'. Для эксперимента требуется минимум 5 подтверждений и 5 ложных тревог. Используются 8 числовых признаков, логистическая регрессия с L2-регуляризацией. Исходный Risk Score и results.csv неизменны. Адаптация может только повысить приоритет непроверенной операции.</p>'+
 '<div class="review-actions">'+(ready?btn('Обучить модель по обратной связи','feedback-train','','primary'):'<button class="button secondary" disabled>Обучить модель по обратной связи</button>')+(c.done?btn('Скачать разметку CSV','feedback-export','','secondary'):'<button class="button secondary" disabled>Скачать разметку CSV</button>')+(reviewAudit.length?btn('Журнал решений','audit-export','','secondary'):'')+(reviewRecords.size?btn('Очистить разметку набора','feedback-clear','','ghost'):'')+'</div>'+
 (feedbackModel?'<p class="inline-notice">Обучено на '+feedbackModel.n+' метках ('+feedbackModel.pos+' / '+feedbackModel.neg+'). Экспериментальные индексы непроверенных операций:</p>'+top.map(([id,v])=>'<div class="list-row"><div class="grow"><b>'+esc(id)+'</b><small>Исходный Risk Score: '+txMap.get(id).score+'</small></div><b>'+v+'/100</b>'+btn('Открыть','investigate',id,'ghost')+'</div>').join('')+'<p class="chart-note">Обучение и отложенная проверка разделены. Метки аналитика могут быть нерепрезентативны; для рабочего использования нужна независимая валидация.</p>':'<p class="chart-note">Модель не обучается автоматически. При изменении разметки предыдущий эксперимент сбрасывается.</p>')+
 (feedbackModel?'<div class="card section-gap"><h3>Отложенная проверка: '+feedbackModel.holdout+' меток</h3><p class="muted">Обучение: '+feedbackModel.train+' меток. F1 исходный: '+metricPercent(feedbackModel.baseline.f1)+' · F1 адаптивный: '+metricPercent(feedbackModel.adaptive.f1)+' · FPR исходный / адаптивный: '+metricPercent(feedbackModel.baseline.fpr)+' / '+metricPercent(feedbackModel.adaptive.fpr)+'.</p><p class="chart-note">'+(feedbackModel.eligible?'Внутренний контроль пройден; можно включить экспериментальное ранжирование.':'Адаптивное ранжирование заблокировано: нужно не менее 12 меток каждого класса и улучшение F1 без роста FPR.')+'</p>'+(feedbackModel.eligible?btn(feedbackModel.active?'Выключить адаптивную очередь':'Включить адаптивную очередь','feedback-toggle','','primary'):'')+'</div>':'')+
 '<p class="chart-note">Разметка пользовательских данных хранится только в памяти вкладки; экспорт содержит идентификатор операции, решение, текущие числовые признаки и версию признаков. Для демо решения могут сохраняться в браузере. Используйте только обезличенные данные.</p></section>';
}
function feedbackCsv(){
 const safe=s=>csvField(/^(?:\s*[=+@\-]|[\t\r\n])/.test(String(s))?"'"+s:s);
 const header=['TRANSACTION_ID','LABEL','REVIEWED_AT','RISK_AT_REVIEW','ML_MODE_AT_REVIEW','NOTE','FEATURE_VERSION',...data.ml_config.features.map((f,i)=>i===0?'log1p_amount_ratio_personal_neutral':[3,4].includes(i)?'log1p_'+f.id:f.id)];
 const rows=[...reviewRecords.values()].filter(r=>r.label==='fraud'||r.label==='clear').map(r=>[safe(r.id),r.label==='fraud'?1:0,safe(r.at),r.score??'',safe(r.mode),safe(r.note),data.ml_config.feature_version,...txMap.get(r.id).learning_features]);
 return header.join(',')+'\n'+rows.map(row=>row.join(',')).join('\n')+'\n';
}
function investigation(){
 let t=txMap.get(selected)||sorted[0];if(!t)return header('Расследования','Нет операций.');
 const related=relevant(t), chain=data.chains.filter(c=>c.ids.includes(t.id)), totals={};related.forEach(q=>totals[q.currency]=(totals[q.currency]||0)+q.amount);
 return header('Расследования','Проследите связи, сигналы и хронологию для выбранной операции.',btn(sym('download')+' Отчёт по операции','case-export',t.id,'primary'))+
 '<div class="invest-grid"><aside class="card queue"><h3>Очередь проверки</h3>'+(feedbackModel?.active?'<p class="chart-note">Адаптивный приоритет включён</p>':'')+'<input class="field" id="queue-search" placeholder="ID или счёт" value="'+esc(filters.queueSearch)+'">'+reviewFilter('queue-review',filters.queueReview)+'<div id="queue-items"></div></aside><div class="stack">'+
 '<section class="card score-card"><div><div class="eyebrow">ОПЕРАЦИЯ '+esc(t.id)+'</div><h2>'+cash(t.amount,t.currency)+'</h2><div class="flow-line">'+accountChip(t.sender)+sym('arrow')+accountChip(t.recipient)+'</div><p class="muted" style="margin-top:8px">'+esc(t.time)+(t.geo?' · '+esc(t.geo):'')+'</p></div><div><div class="score-big '+t.level+'-text">'+t.score+'<small>/100</small></div>'+tag(t.level)+'</div></section>'+reviewPanel(t)+
 '<div class="grid2" style="margin:0"><section class="card"><div class="card-head"><h2>Причины оценки</h2></div><div class="reasons-list">'+t.reasons.map(r=>'<div class="reason-card"><span data-icon>'+icon('info')+'</span><span>'+esc(r)+'</span></div>').join('')+'</div></section><section class="card"><div class="card-head"><h2>Профиль аномалий</h2><small>Баллы по категориям</small></div>'+categories(t)+'<p class="chart-note">Сумма ограничена 100; категории имеют собственные пределы.</p></section></div>'+
 amountProfile(t)+scoreCalculation(t)+mlExplanation(t)+
 '<section class="card"><div class="card-head"><div><h2>Хронология связанных операций</h2><p class="muted">'+related.length+' операций · '+Object.entries(totals).map(([c,v])=>cash(v,c)).join(' · ')+' (сумма операций, не уникальные средства)</p></div>'+btn(sym('network')+' Открыть граф','graph',t.sender,'ghost')+'</div>'+
 '<div class="timeline">'+related.slice(0,100).map(q=>'<div class="timeline-item '+(q.id===t.id?'selected':'')+'"><span class="risknum '+q.level+'">'+q.score+'</span><b>'+esc(q.sender)+' → '+esc(q.recipient)+' · '+cash(q.amount,q.currency)+'</b><small>'+esc(q.time)+' · <button class="text-button" data-action="investigate" data-id="'+esc(q.id)+'">'+esc(q.id)+'</button></small></div>').join('')+'</div>'+
 (related.length>100?'<p class="muted">Показаны первые 100 связанных операций.</p>':'')+
 (chain.length?'<p class="inline-notice">Найденные структуры: '+esc([...new Set(chain.map(c=>chainLabels[c.kind]))].join(', '))+'</p>':'')+'</section>'+
 '<section class="card"><div class="card-head"><h2>Все обнаруженные признаки</h2></div>'+ (t.signals.length?t.signals.map(k=>'<div class="list-row"><div class="grow"><b>'+esc(rulesMap.get(k).name)+'</b><small>'+esc(t.details[k])+'<br>Категория: '+esc(data.groups[rulesMap.get(k).category])+'</small></div><span class="tag custom">+'+rulesMap.get(k).weight+'*</span></div>').join(''):'<p class="muted">Нет активных признаков.</p>')+'<p class="chart-note">* Номинальные веса; фактически учтённые баллы указаны в расчёте Risk Score выше.</p></section>'+
 '<section class="card"><div class="card-head"><h2>Автоматическое заключение</h2></div><p>'+esc(conclusion(t))+'</p><p class="chart-note">Оценка не является доказательством мошенничества.</p></section></div></div>'
}
function renderQueue(){let q=filters.queueSearch.toLowerCase(),arr=[...sorted].sort((a,b)=>queuePriority(b)-queuePriority(a)).filter(t=>(queuePriority(t)>=40||t.id===selected||q)&&(t.id===selected||reviewMatches(t,filters.queueReview))&&[t.id,t.sender,t.recipient,originalIds.get(t.id)||''].some(x=>x.toLowerCase().includes(q)));
 filters.queuePage=Math.max(1,Math.min(filters.queuePage||1,Math.ceil(arr.length/pageSize)));
 const visible=arr.slice((filters.queuePage-1)*pageSize,filters.queuePage*pageSize);
 $('#queue-items').innerHTML=(visible.map(t=>'<button class="queue-item '+(t.id===selected?'active':'')+'" data-action="investigate" data-id="'+esc(t.id)+'"><span><b>'+esc(t.id)+'</b><small>'+esc(t.sender)+' → '+esc(t.recipient)+'</small>'+reviewBadge(t.id)+'</span><span class="risknum '+t.level+'">'+queuePriority(t)+'</span></button>').join('')||'<p class="muted">Нет результатов.</p>')+pagination(arr.length,filters.queuePage,'queue')}
function network(){
 if(!accountMap.has(graphCenter))graphCenter=data.accounts[0].id;
 return header('Граф связей','Исследуйте направления переводов, соседей и цепочки посредников.',btn(sym('investigation')+' Расследование','investigation-account',graphCenter,'primary'))+
 '<div class="network-layout"><section class="card network-card"><div class="network-tools"><input class="field" id="graph-search" list="account-list" value="'+esc(graphCenter)+'" placeholder="Выберите счёт" aria-label="Центральный счёт"><datalist id="account-list">'+data.accounts.slice(0,200).map(a=>'<option value="'+esc(a.id)+'"></option>').join('')+'</datalist>'+btn('Найти','find-account','','secondary')+'<select class="field" id="depth" aria-label="Число шагов"><option value="1" '+(depth===1?'selected':'')+'>1 шаг</option><option value="2" '+(depth===2?'selected':'')+'>2 шага</option></select></div><div class="network-tools">'+btn('−','zoom-out','','ghost')+btn('+','zoom-in','','ghost')+btn('Сбросить вид','reset-view','','ghost')+(chainIndex>=0?btn('Снять выделение','clear-chain','','ghost'):'')+'</div><div id="graph-meta" class="muted section-gap"></div><div class="graph-canvas" id="graph-canvas"></div><div class="graph-legend">'+['high','medium','low'].map(l=>'<div class="legend-row"><span class="color-dot '+l+'"></span>'+labels[l]+' риск</div>').join('')+'<div class="legend-row"><span style="background:#bdadff;width:14px;height:2px"></span>Выделенная цепочка</div></div><p class="chart-note">Нажмите на узел, чтобы открыть его связи. Стрелки показывают направление; перетаскивайте фон для перемещения.</p></section><aside class="stack"><div class="card" id="graph-account"></div><div class="card"><div class="card-head"><h2>Цепочки</h2><span class="muted">'+data.chains.length+'</span></div><div style="max-height:430px;overflow:auto">'+data.chains.slice(0,100).map((c,i)=>'<button class="chain-card '+(i===chainIndex?'active':'')+'" data-action="chain" data-id="'+i+'"><strong>'+esc(chainLabels[c.kind])+'</strong><p>'+c.accounts.map(esc).join(' → ')+'</p><small>'+c.ids.length+' операций · '+esc(c.start.slice(0,16))+'</small></button>').join('')+(!data.chains.length?'<p class="muted">Хронологические цепочки не найдены.</p>':'')+'</div></div></aside></div>'
}
function renderGraph(){
 const center=graphCenter, a=accountMap.get(center), selectedChain=chainIndex>=0?data.chains[chainIndex]:null;
 let neighbors=new Map;for(let t of data.transactions){if(!neighbors.has(t.sender))neighbors.set(t.sender,new Set);if(!neighbors.has(t.recipient))neighbors.set(t.recipient,new Set);neighbors.get(t.sender).add(t.recipient);neighbors.get(t.recipient).add(t.sender)}
 const distances=new Map([[center,0]]);let frontier=[center];
 for(let d=1;d<=depth;d++){let next=[];for(let id of frontier)for(let n of neighbors.get(id)||[])if(!distances.has(n)){distances.set(n,d);next.push(n)}frontier=next}
 let all=[...distances.keys()].sort((x,y)=>distances.get(x)-distances.get(y)||(accountMap.get(y).score-accountMap.get(x).score)||x.localeCompare(y));
 let pinned=selectedChain?[...new Set(selectedChain.accounts)]:[];
 let included=[...new Set([center,...pinned,...all])].slice(0,35), includedSet=new Set(included);
 const W=760,H=520, p=new Map([[center,[W/2,H/2]]]);
 let groups=[included.filter(x=>x!==center&&distances.get(x)===1),included.filter(x=>x!==center&&distances.get(x)!==1)];
 groups.forEach((g,gi)=>g.forEach((id,i)=>{let r=gi===0?(groups[0].length>14?184:130):225, ang=(i/g.length)*Math.PI*2-Math.PI/2+(gi?.16:0);p.set(id,[W/2+Math.cos(ang)*r*1.3,H/2+Math.sin(ang)*r])}));
 const byEdge=new Map, selIds=new Set(selectedChain?.ids||[]);
 for(let t of data.transactions)if(includedSet.has(t.sender)&&includedSet.has(t.recipient)&&t.sender!==t.recipient){
  const key=JSON.stringify([t.sender,t.recipient]);let e=byEdge.get(key);if(!e){e={a:t.sender,b:t.recipient,count:0,selected:false,high:false,ids:[]};byEdge.set(key,e)}e.count++;e.ids.push(t.id);e.selected||=selIds.has(t.id);e.high||=t.score>=70;
 }
 let lines='';for(let e of byEdge.values()){
  let [x1,y1]=p.get(e.a),[x2,y2]=p.get(e.b), dx=x2-x1,dy=y2-y1,dist=Math.hypot(dx,dy)||1, ux=dx/dist,uy=dy/dist;
  let rev=byEdge.has(JSON.stringify([e.b,e.a])), offset=rev?6:0;
  x1+=ux*17-uy*offset;y1+=uy*17+ux*offset;x2-=ux*21+uy*offset;y2-=uy*21-ux*offset;
  let cls=e.selected?'chain-edge':e.high?'selected-edge':'';
  lines+='<line class="graph-edge '+cls+'" x1="'+x1+'" y1="'+y1+'" x2="'+x2+'" y2="'+y2+'" marker-end="url(#'+(e.selected?'arr-purple':e.high?'arr-red':'arr-gray')+')"><title>'+esc(e.a)+' → '+esc(e.b)+' · '+e.count+' операций</title></line>';
 }
 let nodes=included.map(id=>{const [x,y]=p.get(id),node=accountMap.get(id),color={high:'#ff7792',medium:'#f3c477',low:'#58d4b2'}[node.level],radius=id===center?21:15;
  return '<g class="graph-node" tabindex="0" role="button" aria-label="Счёт '+esc(id)+', риск '+node.score+'" data-action="graph" data-id="'+esc(id)+'" transform="translate('+x+' '+y+')"><circle r="'+radius+'" fill="#172232" stroke="'+color+'" stroke-width="'+(id===center?4:2)+'"/><circle r="'+(radius-5)+'" fill="'+color+'" fill-opacity=".19"/><text y="4">'+node.score+'</text><text y="'+(radius+17)+'">'+esc(id.length>18?id.slice(0,16)+'…':id)+'</text><title>'+esc(id)+' · '+node.score+'/100</title></g>'}).join('');
 $('#graph-canvas').innerHTML='<svg viewBox="0 0 '+W+' '+H+'" role="group" aria-label="Граф связей счетов"><defs>'+[['gray','#718198'],['red','#ff7792'],['purple','#bdadff']].map(([k,c])=>'<marker id="arr-'+k+'" markerWidth="7" markerHeight="7" refX="6" refY="3" orient="auto"><path d="M0 0L6 3L0 6Z" fill="'+c+'"/></marker>').join('')+'</defs><g id="graph-layer" transform="'+graphTransform()+'">'+lines+nodes+'</g></svg>';
 $('#graph-meta').textContent='Центр: '+center+' · '+included.length+' узлов · '+byEdge.size+' направленных связей'+(all.length>35?' · показаны 35 из '+all.length+' соседей (приоритет по риску)':'');
 $('#graph-account').innerHTML='<div class="eyebrow">ВЫБРАННЫЙ СЧЁТ</div><h2>'+esc(a.id)+'</h2><div class="score-big '+a.level+'-text" style="margin:13px 0 7px">'+a.score+'<small>/100</small></div>'+tag(a.level)+'<div class="list-row"><span class="grow">Входящие операции</span><b>'+a.incoming+'</b></div><div class="list-row"><span class="grow">Исходящие операции</span><b>'+a.outgoing+'</b></div><div class="reasons-list">'+a.reasons.map(r=>'<div class="reason-card">'+esc(r)+'</div>').join('')+'</div>'+'<p class="chart-note">Риск счёта равен максимальному риску связанной операции.</p>'+btn('Почему '+a.score+'?','investigate',a.top_transaction_id,'ghost');
}
function graphTransform(){return 'translate('+graphOffset[0]+' '+graphOffset[1]+') translate(380 260) scale('+zoom+') translate(-380 -260)'}
function updateGraphTransform(){const g=$('#graph-layer');if(g)g.setAttribute('transform',graphTransform())}
function analystPanel(){
 return '<div class="grid2"><section class="card"><div class="card-head"><h2>Помощник аналитика</h2>'+sym('investigation')+'</div><p class="muted">Ответы формируются из результатов текущего анализа, без внешней языковой модели.</p><select class="field" id="assistant-question" style="width:100%;margin:12px 0" aria-label="Вопрос помощнику"><option value="priority">Что проверять в первую очередь?</option><option value="custom">Какие собственные признаки найдены?</option><option value="chain">Какие цепочки обнаружены?</option><option value="meaning">Что означает Risk Score?</option></select><div id="assistant-answer">'+assistantAnswer('priority')+'</div></section><section class="card"><div class="card-head"><h2>Оценка потенциальной экономии</h2>'+sym('clock')+'</div><p class="muted">Сравните ручную проверку всех операций с первичной проверкой очереди высокого риска.</p><label class="muted" style="display:block;margin:12px 0 6px">Условное время проверки одной операции (мин.)</label><input id="minutes" class="field" type="number" min="1" max="120" step="1" value="5" style="width:100%"><div id="saving-output" style="margin-top:12px">'+savingAnswer(5)+'</div><p class="chart-note">Гипотетический расчёт, не измеренная экономия и не рекомендация пропускать остальные операции.</p></section></div>'
}
function assistantAnswer(q){
 if(q==='priority')return '<p class="muted">Приоритетны операции с высоким Risk Score. Первые в очереди:</p>'+sorted.filter(t=>t.score>=70).slice(0,3).map(t=>'<div class="list-row"><div class="grow"><b>'+esc(t.id)+'</b><small>'+esc(t.reasons[0])+'</small></div>'+risk(t.score,t.level)+btn('Открыть','investigate',t.id,'ghost')+'</div>').join('')+(!sorted.some(t=>t.score>=70)?'<p>Высокорисковых операций не найдено. Это не исключает риск.</p>':'');
 if(q==='custom')return data.rules.filter(r=>r.custom&&r.hits).map(r=>'<div class="list-row"><span class="grow">'+esc(r.name)+'</span>'+btn(String(r.hits)+' операций','rule',r.id,'ghost')+'</div>').join('')||'<p class="muted">Собственные признаки не обнаружены.</p>';
 if(q==='chain')return '<p>Найдено '+data.chains.length+' хронологических структур. '+(data.chains.some(c=>c.kind==='cycle')?'Есть замкнутые циклы.':'Замкнутые циклы не найдены.')+'</p>'+btn('Исследовать граф','page','network','ghost');
 return '<p>Risk Score — приоритет проверки, не вероятность мошенничества. Низкий: 0–39, средний: 40–69, высокий: 70–100. Решение всегда принимает человек.</p>'
}
function savingAnswer(m){m=Number(m);if(!Number.isFinite(m)||m<1||m>120)return '<p class="error">Выберите от 1 до 120 минут.</p>';const high=data.stats.levels.high||0,all=data.stats.count;return '<div class="list-row"><span class="grow">Полная очередь</span><b>'+nfmt(all*m/60)+' ч</b></div><div class="list-row"><span class="grow">Первая очередь ('+high+' операций)</span><b>'+nfmt(high*m/60)+' ч</b></div><div class="list-row"><span class="grow">Перераспределённое время</span><b class="low-text">'+nfmt((all-high)*m/60)+' ч</b></div>'}
function modelSettingsLines(){
 const c=data.ml_config;
 return ['ML: '+data.ml_status,'Чувствительность: '+c.mode_name+' (режим '+c.mode+'); contamination: '+c.contamination,
 'ML-сигналов: '+c.flagged_count+' из '+data.stats.count,
 'Параметры Isolation Forest: n_estimators='+c.n_estimators+'; random_state='+c.random_state+'; max_samples='+c.max_samples+'; минимум строк='+c.min_rows+
 '; признаки='+c.features.length+'; вклад в риск до '+c.max_points+' баллов',
 'Профиль суммы: отдельные медианы прежних исходящих и входящих переводов той же валюты (минимум '+c.amount_profile.min_history+'); максимум отношений по доступным профилям; при отсутствии обоих профилей общая медиана справочная, отношение для ML равно 1. Порог крупной суммы: '+c.amount_profile.large_threshold+'×.',
 'Версия признаков: '+c.feature_version,
 'Число отмеченных аномалий может отличаться от целевой доли; это не вероятность мошенничества.'];
}
function nonstandardWarning(){
 const c=data.ml_config;
 return !c.active||c.mode!=='standard'?'<p class="inline-notice config-warning">Текущая конфигурация отличается от стандартного активного ML. Экспорт соответствует текущему анализу; укажите конфигурацию в конкурсном отчёте.</p>':'';
}
function modelPanel(){
 const c=data.ml_config;
 const rows=[
 ['ML-модуль',data.ml_status],
 ['Чувствительность',c.active?c.mode_name+' · около '+nfmt(c.contamination*100)+'% аномалий':c.mode_name+' (не применена)'],
 ['contamination (целевая доля)',c.contamination],
 ['Выявлено ML-аномалий',c.flagged_count+' из '+nfmt(data.stats.count)],
 ['Деревья (n_estimators)',c.n_estimators],['Фиксированный seed',c.random_state],['Выборка на дерево',c.max_samples+' (до 256)'],
 ['Минимум строк для ML',c.min_rows],['Максимальный вес ML',c.max_points+' баллов'],
 ['Доступные сигналы',data.rules.filter(r=>r.available).length+' / '+data.rules.length]
 ];
 return '<section class="card model-card" id="model-method"><div class="card-head"><h2>Модель риска</h2>'+sym('shield')+'</div>'+
 '<p class="muted">Risk Score — сумма весов сработавших правил и ML-сигнала с лимитами категорий и пределом 100. Это приоритет проверки, не вероятность мошенничества.</p>'+
 '<div class="model-params">'+rows.map(([k,v])=>'<div class="list-row"><span class="grow muted">'+esc(k)+'</span><b>'+esc(v)+'</b></div>').join('')+'</div>'+
 '<p class="chart-note">Чувствительность задаёт целевую долю ML-аномалий, а не вероятность мошенничества. Фактическое число может отличаться из-за совпадения оценок. Веса правил не меняются.</p>'+
 '<details class="method-details"><summary>8 числовых признаков Isolation Forest</summary><ul class="method-steps">'+c.features.map(f=>'<li>'+esc(f.name)+'</li>').join('')+'</ul><p class="chart-note">Сумма нормируется по персональному профилю исходящих переводов отправителя и входящих получателя за предшествующий период в той же валюте. При недостатке обоих профилей отношение для ML равно 1; общая медиана только справочная. Модель обучается на текущем CSV без разметки. В расследовании показана локальная проверка замены каждого признака типичным значением. Точность не измерена без проверенной разметки.</p></details>'+
 '<div class="report-actions">'+btn('Настройки нового анализа','configure')+'</div></section>';
}
function reports(){
 const rulesHtml=Object.entries(data.groups).map(([k,name])=>'<div class="rule-category"><h2>'+esc(name)+'</h2><div class="report-grid">'+data.rules.filter(r=>r.category===k).map(r=>'<section class="rule-card"><div class="top"><h3>'+esc(r.name)+'</h3><span class="tag '+(r.available?'good':'off')+'">'+(r.available?'Активен':'Нет данных')+'</span></div><div class="meta">'+(r.custom?'<span class="tag custom">Свой признак</span>':'')+'<span class="muted">Найдено: '+r.hits+'</span><span class="rule-weight">+'+r.weight+' баллов до лимита</span></div><p>'+esc(r.note||'Сигнал учитывается вместе с остальными признаками; лимит категории '+data.caps[k]+' баллов.')+'</p>'+(r.hits?'<button class="text-button" data-action="rule" data-id="'+r.id+'">Посмотреть совпадения →</button>':'')+'</section>').join('')+'</div></div>').join('');
 return header('Правила и экспорт','Прозрачность модели и подготовка конкурсных материалов.',dlBtn())+
 '<div class="grid2 model-report-grid"><section class="card"><div class="card-head"><h2>Конкурсный results.csv</h2>'+sym('download')+'</div><p class="muted">Ровно две колонки: TRANSACTION_ID, RISK_SCORE. Порядок строк сохраняется, оценки совпадают с интерфейсом.</p><p class="inline-notice">'+data.stats.count+' операций · '+(isDemo?'демонстрационный набор, не для сдачи':data.stats.count===1000?'размер соответствует требованиям кейса':'проверьте: требуется 1000 операций')+'</p>'+nonstandardWarning()+'<div class="report-actions" style="margin-top:14px">'+dlBtn()+btn(sym('file')+' Отчёт анализа','summary')+'</div></section>'+modelPanel()+'</div>'+
 '<section class="card section-gap"><div class="card-head"><div><h2>Проверка качества и обучение</h2><p class="muted">Матрица ошибок, независимые метки и обратная связь аналитика.</p></div>'+btn('К качеству модели','page','quality','primary')+'</div></section>'+analystPanel()+'<section class="card section-gap"><div class="card-head"><h2>Доступность данных</h2></div><div class="report-grid" style="margin:0">'+Object.entries(data.mapping).map(([k,v])=>'<div class="list-row"><span class="grow muted">'+esc(k)+'</span><b>'+esc(v)+'</b></div>').join('')+'</div><p class="chart-note">Если география или возвраты отсутствуют в CSV, соответствующие признаки отключаются. Ничего не додумывается.</p></section>'+
 '<div class="notice">'+sym('info')+'<span>'+data.notes.map(esc).join(' ')+'</span></div>'+rulesHtml;
}
function csvField(s){s=String(s);return /[",\n\r]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s}
function download(name,text,kind='text/plain;charset=utf-8'){const url=URL.createObjectURL(new Blob([text],{type:kind}));const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000)}
function exportCsv(){const restore=!isDemo&&originalIds.size&&confirm('Восстановить исходные ID в results.csv локально? Файл будет содержать исходные идентификаторы. Отмена — экспорт псевдонимов.');download('results.csv','TRANSACTION_ID,RISK_SCORE\n'+data.transactions.map(t=>csvField(restore?(/^(?:\s*[=+@\-]|[\t\r\n])/.test(originalIds.get(t.id)||'')?"'"+originalIds.get(t.id):originalIds.get(t.id)||t.id):t.id)+','+t.score).join('\n')+'\n','text/csv;charset=utf-8');toast(isDemo?'Скачан демонстрационный results.csv — не для сдачи.':nonstandardWarning()?'results.csv скачан. Запишите нестандартную конфигурацию ML в отчёте.':'results.csv скачан. Добавьте файл в корень репозитория.')}
function exportCase(id){let t=txMap.get(id);if(!t)return;download('case_'+id.replace(/[^a-zA-Z0-9_-]/g,'_')+'.txt',[
 'ORBITRACE — расследование',isDemo?'Демонстрационные данные':sourceName,'Операция: '+t.id,'Отправитель: '+t.sender,'Получатель: '+t.recipient,'Сумма: '+t.amount+' '+t.currency,'Risk Score: '+t.score+'/100',...modelSettingsLines(),'Решение аналитика: '+reviewLabel(id),'Комментарий: '+(reviewRecords.get(id)?.note||'') , 'Дата решения: '+(reviewRecords.get(id)?.at||'—'),'Причины: '+t.reasons.join('; '),'Все сигналы: '+t.signals.map(k=>rulesMap.get(k).name+' (+'+rulesMap.get(k).weight+' до лимита): '+t.details[k]).join('; '),...explanationLines(t),'Хронология:',...relevant(t).map(q=>q.time+' | '+q.id+' | '+q.sender+' → '+q.recipient+' | '+q.amount+' '+q.currency),conclusion(t),'Риск — не доказательство мошенничества.'].join('\n'));toast('Отчёт скачан.')
}
function summary(){download('orbitrace_report.txt',['ORBITRACE — отчёт',isDemo?'ДЕМО: искусственный набор':sourceName,...(batchSummary?['Файлов: '+batchSummary.files+'; исходных строк: '+batchSummary.total+'; удалено дублей: '+batchSummary.duplicates]:[]),'Период: '+data.stats.from+' — '+data.stats.to,'Всего операций: '+data.stats.count,'Счетов: '+data.stats.accounts,'Высокий риск: '+(data.stats.levels.high||0),'Цепочек: '+data.stats.chains,'Ручная разметка: '+reviewCounts().fraud+' подтверждено / '+reviewCounts().clear+' ложных тревог',...modelSettingsLines(),'Сигналы:',...data.rules.map(r=>{const t=data.transactions.find(t=>t.signals.includes(r.id));return r.name+': '+r.hits+(t?' | пример: '+t.id+' — '+t.details[r.id]:'') }),...data.notes].join('\n'));toast('Сводный отчёт скачан.')}
function graph(id){if(!accountMap.has(id)){toast('Счёт не найден.');return}graphCenter=id;chainIndex=-1;zoom=1;graphOffset=[0,0];navigate('network')}
function investigate(id){if(!txMap.has(id))return;selected=id;navigate('investigation')}
document.addEventListener('click',e=>{
 const nav=e.target.closest('#nav button');if(nav){navigate(nav.dataset.page);return}
 const b=e.target.closest('[data-action]');if(!b||b.disabled)return;const act=b.dataset.action,id=b.dataset.id;
 if(act.startsWith('live-')&&typeof handleLiveAction==='function'){handleLiveAction(act,id);return}
 switch(act){
 case 'page':navigate(id);break;case 'validation-clear':validationLabels.clear();validationName='';render();break;case 'export':exportCsv();break;case 'case-export':exportCase(id);break;case 'summary':summary();break;
 case 'review-fraud':case 'review-clear':case 'review-review':case 'review-reset':
  if(setReview(id,act.slice(7),$('#review-note')?.value||'')){render();toast(reviewStorageOK?'Решение сохранено.':'Решение сохранено только в сессии.')}break;
 case 'review-next':{const order=[...sorted].sort((a,b)=>queuePriority(b)-queuePriority(a));const at=order.findIndex(t=>t.id===id);const next=[...order.slice(at+1),...order.slice(0,at)].find(t=>reviewMatches(t,'pending'));if(next)investigate(next.id);else toast('Все операции размечены.');break}
 case 'feedback-clear':if(confirm('Удалить все решения аналитика для текущего набора из браузера?')){reviewRecords.clear();reviewAudit.push({id:'',action:'clear_all',at:new Date().toISOString(),score:''});persistReviews();feedbackModel=null;render();toast('Разметка удалена.')}break;
 case 'audit-export':download('orbitrace_audit.csv','TRANSACTION_ID,ACTION,TIME,RISK_SCORE\n'+reviewAudit.map(r=>[csvField(r.id),r.action,r.at,r.score].join(',')).join('\n')+'\n','text/csv;charset=utf-8');break;
 case 'feedback-export':if(reviewCounts().done)download('analyst_feedback.csv',feedbackCsv(),'text/csv;charset=utf-8');break;
 case 'feedback-toggle':if(feedbackModel?.eligible){feedbackModel.active=!feedbackModel.active;render();toast(feedbackModel.active?'Адаптивная очередь включена.':'Базовая очередь восстановлена.')}break;
 case 'feedback-train':feedbackModel=trainFeedbackModel();render();toast(feedbackModel?'Экспериментальная модель обучена.':'Нужно минимум 5 меток каждого класса.');break;
 case 'investigate':investigate(id);break;case 'graph':graph(id);break;
 case 'investigation-account':{const t=sorted.find(t=>t.sender===id||t.recipient===id);if(t)investigate(t.id);break}
 case 'rule':filters.rule=id;filters.risk='all';filters.txSearch='';filters.txPage=1;navigate('transactions');break;
 case 'tx-prev':filters.txPage--;renderTransactions();break;case 'tx-next':filters.txPage++;renderTransactions();break;
 case 'queue-prev':filters.queuePage--;renderQueue();break;case 'queue-next':filters.queuePage++;renderQueue();break;
 case 'acc-prev':filters.accPage--;renderAccounts();break;case 'acc-next':filters.accPage++;renderAccounts();break;
 case 'find-account':graph($('#graph-search').value.trim());break;
 case 'zoom-in':zoom=Math.min(2.3,zoom+.2);updateGraphTransform();break;case 'zoom-out':zoom=Math.max(.55,zoom-.2);updateGraphTransform();break;
 case 'reset-view':zoom=1;graphOffset=[0,0];updateGraphTransform();break;
 case 'clear-chain':chainIndex=-1;render();break;
 case 'chain':chainIndex=Number(id);graphCenter=data.chains[chainIndex].accounts[0];zoom=1;graphOffset=[0,0];render();break;
 case 'demo':loadDemo();break;case 'configure':if(typeof liveStop==='function')liveStop();$('#upload-dialog').showModal();break;
 }
});
document.addEventListener('input',e=>{
 const id=e.target.id,v=e.target.value;
 if(id==='tx-search'){filters.txSearch=v;filters.txPage=1;renderTransactions()}
 if(id==='acc-search'){filters.accSearch=v;filters.accPage=1;renderAccounts()}
 if(id==='queue-search'){filters.queueSearch=v;filters.queuePage=1;renderQueue()}
 if(id==='graph-search'){const list=$('#account-list');const q=v.toLowerCase();if(list)list.innerHTML=data.accounts.filter(a=>a.id.toLowerCase().includes(q)).slice(0,200).map(a=>'<option value="'+esc(a.id)+'"></option>').join('')}
 if(id==='minutes')$('#saving-output').innerHTML=savingAnswer(v);
});
document.addEventListener('change',e=>{let id=e.target.id,v=e.target.value;
 if(id==='validation-threshold'){validationThreshold=Number(v);render();return}
 if(id==='validation-file'){const file=e.target.files[0];if(!file)return;const current=data.dataset_id;(async()=>{try{if(file.size>10*1024*1024)throw Error('Максимум 10 МБ.');const labels=parseValidation(await file.text());if(data.dataset_id!==current)return;validationLabels=labels;validationName=file.name;render()}catch(err){const el=$('#validation-error');if(el)el.textContent=err.message}})();return}
 if(id.startsWith('live-')&&typeof handleLiveSetting==='function'){handleLiveSetting(id,v,e.target.checked);return}
 if(id==='tx-risk'){filters.risk=v;filters.txPage=1;renderTransactions()}
 if(id==='tx-rule'){filters.rule=v;filters.txPage=1;renderTransactions()}
 if(id==='tx-sort'){filters.sort=v;filters.txPage=1;renderTransactions()}
 if(id==='acc-risk'){filters.accRisk=v;filters.accPage=1;renderAccounts()}
 if(id==='depth'){depth=Number(v);renderGraph()}
 if(id==='tx-review'){filters.review=v;filters.txPage=1;renderTransactions()}
 if(id==='queue-review'){filters.queueReview=v;filters.queuePage=1;renderQueue()}
 if(id==='assistant-question')$('#assistant-answer').innerHTML=assistantAnswer(v);
});
document.addEventListener('keydown',e=>{if(e.target.id==='graph-search'&&e.key==='Enter')graph(e.target.value.trim());if(e.target.matches('.graph-node')&&(e.key==='Enter'||e.key===' ')){e.preventDefault();graph(e.target.dataset.id)}});
let dragging=null;
document.addEventListener('pointerdown',e=>{if(e.target.closest('#graph-canvas')&&!e.target.closest('.graph-node')){dragging={x:e.clientX,y:e.clientY,offset:[...graphOffset]};e.preventDefault()}});
document.addEventListener('pointermove',e=>{if(!dragging)return;const svg=$('#graph-canvas svg');if(!svg){dragging=null;return}const scale=760/svg.getBoundingClientRect().width;graphOffset=[dragging.offset[0]+(e.clientX-dragging.x)*scale,dragging.offset[1]+(e.clientY-dragging.y)*scale];updateGraphTransform()});
document.addEventListener('pointerup',()=>dragging=null);document.addEventListener('pointercancel',()=>dragging=null);
$('#menu').addEventListener('click',()=>$('#sidebar').classList.toggle('open'));
$('#upload').addEventListener('click',()=>{if(typeof liveStop==='function')liveStop();$('#upload-dialog').showModal()});
$('#ml').addEventListener('change',updateSensitivity);
$('#ml-sensitivity').addEventListener('change',updateSensitivity);
$('#file').addEventListener('change',e=>readFiles(e.target.files));
$('#drop').addEventListener('dragover',e=>{e.preventDefault();$('#drop').classList.add('drag')});$('#drop').addEventListener('dragleave',()=>$('#drop').classList.remove('drag'));$('#drop').addEventListener('drop',e=>{e.preventDefault();$('#drop').classList.remove('drag');readFiles(e.dataTransfer.files)});
const mappingFields={id:'ID транзакции *',sender:'Отправитель *',recipient:'Получатель *',amount:'Сумма *',time:'Дата и время *',type:'Тип операции',status:'Статус',geo:'Регион/страна получателя',currency:'Валюта',created:'Дата открытия счёта'};
const stage=msg=>$('#import-progress').textContent=msg;
const paint=()=>new Promise(resolve=>setTimeout(resolve,0));
async function readFiles(list){
 if(busy||!list?.length)return;const version=++readVersion,files=Array.from(list);
 pendingFiles=[];$('#mapping').innerHTML='';$('#batch-files').textContent='';$('#upload-error').textContent='';$('#analyze').disabled=true;
 if(files.length>PRIVATE_MAX_FILES||files.reduce((s,f)=>s+f.size,0)>PRIVATE_MAX_BYTES){$('#upload-error').textContent='Максимум 20 файлов и 25 МБ суммарно.';stage('');return}
 const prepared=[];let count=0;
 try{
  for(const [i,file] of files.entries()){
   stage('Чтение файла '+(i+1)+' из '+files.length+'…');
   if(!/\.csv$/i.test(file.name))throw Error('Выберите файлы с расширением .csv.');
   const buf=await file.arrayBuffer();if(version!==readVersion)return;
   let raw;try{raw=new TextDecoder('utf-8',{fatal:true}).decode(buf)}catch{raw=new TextDecoder('windows-1251').decode(buf)}
   const rows=privacyRows(raw),headers=rows[0];count+=rows.length-1;
   if(count>PRIVATE_MAX_ROWS)throw Error('Суммарно более 50 000 строк.');
   let needsMapping=false;try{privacyMapping(headers)}catch{needsMapping=true}
   prepared.push({raw,headers,needsMapping,rows:rows.length-1,name:file.name});
  }
  if(version!==readVersion)return;pendingFiles=prepared;
  $('#file-label').textContent=files.length+' CSV · '+nfmt(count)+' строк';
  $('#batch-files').textContent=prepared.map((f,i)=>(i+1)+'. '+f.name+' ('+nfmt(f.rows)+')').join(' · ');
  $('#mapping').innerHTML=prepared.map((f,i)=>'<details class="method-details" '+(f.needsMapping?'open':'')+'><summary>Колонки файла '+(i+1)+' — '+esc(f.name)+'</summary><div class="mapping-grid">'+Object.entries(mappingFields).map(([k,name])=>'<label>'+name+'<select class="field" data-file-index="'+i+'" data-mapping="'+k+'"><option value="">Авто / отсутствует</option>'+f.headers.map(h=>'<option value="'+esc(h)+'">'+esc(h)+'</option>').join('')+'</select></label>').join('')+'</div></details>').join('');
  stage('Файлы прочитаны локально. Готово к объединению.');$('#analyze').disabled=false;
 }catch(e){if(version===readVersion){pendingFiles=[];$('#upload-error').textContent=e.message;stage('');}}
}
$('#analyze').addEventListener('click',async()=>{
 if(!pendingFiles.length||busy)return;busy=true;$('#analyze').disabled=true;$('#analyze').textContent='Анализируем…';$('#upload-error').textContent='';
 const mappings=pendingFiles.map(()=>({}));document.querySelectorAll('[data-mapping]').forEach(s=>{if(s.value)mappings[Number(s.dataset.fileIndex)][s.dataset.mapping]=s.value});
 try{
  stage('Объединение CSV, проверка дубликатов и псевдонимизация…');await paint();
  const prepared=privacyPrepareBatch(pendingFiles.map((f,i)=>({raw:f.raw,mapping:mappings[i]})));
  stage('Анализ '+nfmt(prepared.unique)+' уникальных операций на сервере · правила, граф и ML…');await paint();
  const body=JSON.stringify({csv:prepared.csv,mapping:prepared.mapping,...currentSettings()});
  if(new TextEncoder().encode(body).length>32*1024*1024)throw Error('Подготовленный запрос превышает 32 МБ. Уменьшите набор.');
  const r=await api('/api/analyze',{method:'POST',headers:{'Content-Type':'application/json'},body});
  stage('Результаты получены. Построение интерфейса…');await paint();
  originalIds=prepared.original;batchSummary={files:prepared.files,total:prepared.total,duplicates:prepared.duplicates};
  setData(r,'Защищённый CSV · '+prepared.files+' файл(ов)',false);resetPending();$('#upload-dialog').close();toast('Анализ завершён: '+nfmt(r.stats.count)+' операций.');
 }catch(e){$('#upload-error').textContent=e.message;stage('Не удалось завершить анализ.');}
 finally{busy=false;$('#analyze').disabled=!pendingFiles.length;$('#analyze').textContent='Начать анализ'}
});
function resetPending(){++readVersion;pendingFiles=[];$('#file').value='';$('#file-label').textContent='Выберите один или несколько CSV';$('#batch-files').textContent='';$('#mapping').innerHTML='';$('#analyze').disabled=true;stage('');}
$('#upload-dialog').addEventListener('cancel',e=>{if(busy)e.preventDefault()});
$('#close-form').addEventListener('submit',e=>{if(busy)e.preventDefault()});
$('#upload-dialog').addEventListener('close',()=>{if(!busy)resetPending()});
$('#clear-session').addEventListener('click',()=>{if(busy)return;if(!confirm('Очистить данные, решения и исходные идентификаторы текущей сессии?'))return;try{for(let i=localStorage.length-1;i>=0;i--){const k=localStorage.key(i);if(k?.startsWith('trace-feedback-v1:'))localStorage.removeItem(k)}}catch{} location.reload()});
$('#demo-load').addEventListener('click',()=>{if(busy)return;resetPending();$('#upload-dialog').close();loadDemo()});
try{if(!localStorage.getItem('trace-privacy-v2')){for(let i=localStorage.length-1;i>=0;i--){const k=localStorage.key(i);if(k?.startsWith('trace-feedback-v1:'))localStorage.removeItem(k)}localStorage.setItem('trace-privacy-v2','1')}}catch{}
// Quality evaluation is local; no labels or original identifiers leave the browser.
let validationLabels=new Map(), validationThreshold=70, validationName='';
function confusion(pairs,threshold){
 let tp=0,fp=0,tn=0,fn=0;
 for(const [score,y] of pairs){if(score>=threshold){if(y===1)tp++;else fp++}else if(y===1)fn++;else tn++}
 const divide=(a,b)=>b?a/b:null;
 return {tp,fp,tn,fn,n:pairs.length,precision:divide(tp,tp+fp),recall:divide(tp,tp+fn),
  f1:divide(2*tp,2*tp+fp+fn),fpr:divide(fp,fp+tn),accuracy:divide(tp+tn,pairs.length)};
}
function metricPercent(v){return v===null?'—':nfmt(100*v)+'%'}
function metricsHtml(m){
 return '<div class="quality-grid">'+[['Precision',m.precision],['Recall',m.recall],['F1-score',m.f1],['False Positive Rate',m.fpr],['Accuracy',m.accuracy]].map(([k,v])=>'<div class="quality-metric"><small>'+k+'</small><strong>'+metricPercent(v)+'</strong></div>').join('')+'</div>'+
 '<div class="table-scroll"><table class="explain-table confusion"><thead><tr><th>Факт / прогноз</th><th>Тревога</th><th>Нет тревоги</th></tr></thead><tbody><tr><td>Подтверждено (1)</td><td class="low-text">'+m.tp+' · TP</td><td class="high-text">'+m.fn+' · FN</td></tr><tr><td>Норма (0)</td><td class="high-text">'+m.fp+' · FP</td><td class="low-text">'+m.tn+' · TN</td></tr></tbody></table></div>';
}
function parseValidation(raw){
 const rows=privacyRows(raw), head=rows.shift().map(s=>s.trim().toUpperCase());
 const id=head.indexOf('TRANSACTION_ID'),label=head.indexOf('LABEL');
 if(id<0||label<0||head.length!==2)throw Error('Нужны ровно две колонки: TRANSACTION_ID,LABEL.');
 const reverse=new Map([...originalIds].map(([k,v])=>[v,k])), out=new Map();
 if(rows.length>50000)throw Error('Максимум 50 000 меток.');
 for(const row of rows){if(row.length!==2)throw Error('Некорректная строка CSV.');
  const key=row[id].trim(),value=row[label].trim(),mapped=txMap.has(key)?key:reverse.get(key);
  if(!mapped||!txMap.has(mapped))throw Error('Метка не соответствует текущему набору.');
  if(value!=='0'&&value!=='1')throw Error('LABEL должен быть 0 или 1.');
  if(out.has(mapped))throw Error('Повторяющийся идентификатор в разметке.');
  out.set(mapped,Number(value));
 }
 if(!out.size)throw Error('Нет меток.');
 return out;
}
function quality(){
 const pairs=[...validationLabels].map(([id,y])=>[txMap.get(id).score,y]),m=confusion(pairs,validationThreshold);
 return header('Качество модели','Проверка на независимых, размеченных операциях.')+
 '<section class="card section-gap"><div class="card-head"><div><h2>Загрузить эталонную разметку</h2><p class="muted">CSV: TRANSACTION_ID,LABEL (0 — норма, 1 — подтверждено). Сопоставление выполняется локально.</p></div></div>'+
 '<div class="quality-controls"><label class="button primary" for="validation-file">Выбрать CSV</label><input type="file" id="validation-file" class="sr-only" accept=".csv,text/csv"><label>Порог тревоги <select class="field" id="validation-threshold">'+[40,70].map(x=>'<option '+(x===validationThreshold?'selected':'')+'>'+x+'</option>').join('')+'</select></label>'+
 (validationLabels.size?btn('Очистить метки','validation-clear','','ghost'):'')+'</div><p class="chart-note">Для честной оценки используйте ранее не применявшиеся для настройки правилами и обучением метки, включая обычные операции. Не выбирайте порог после просмотра тестовых результатов.</p><p role="alert" class="error" id="validation-error"></p></section>'+
 (pairs.length?'<section class="card section-gap"><div class="card-head"><h2>Результаты оценки</h2><span class="tag custom">'+esc(validationName)+'</span></div><p class="muted">Размечено '+m.n+' из '+data.stats.count+' операций · порог '+validationThreshold+' / 100.</p>'+metricsHtml(m)+'<p class="chart-note">«—» означает, что метрика не определена. Результат относится только к загруженным меткам; выборочное покрытие может искажать оценку. Это не доказательство качества на реальных банковских данных.</p></section>':'<section class="card section-gap"><h2>Нет независимых меток</h2><p class="muted">Загрузите эталонный файл, чтобы увидеть матрицу ошибок и метрики. Доля ML-аномалий сама по себе не является точностью.</p></section>')+
 feedbackPanel()+'<section class="card"><h2>Ограничения проверки</h2><p class="muted">Тесты на синтетике проверяют ожидаемое поведение, но не заменяют независимую валидацию на реальных обезличенных данных. Для пилота нужна проверка на более позднем периоде, без пересечения клиентов и связанных цепочек, и анализ дрейфа.</p></section>';
}

loadDemo();
