'use strict';
// Separate, in-memory simulation. Imported CSV data and its reviews are untouched.
const LIVE_PAGE_SIZE=15;
const liveInitial=()=>({running:false,inFlight:false,cursor:0,total:120,historyCount:0,
 snapshot:null,eventIds:[],newIds:[],selected:'',filter:'all',listPage:1,
 interval:2000,ml:true,sensitivity:'standard',error:'',lastReceived:null,timer:null,controller:null});
let liveState=liveInitial(),liveGeneration=0;
const liveRender=()=>{if(typeof page!=='undefined'&&page==='live')renderLive()};
function liveStop(redraw=true){
 liveState.running=false;
 clearTimeout(liveState.timer);liveState.timer=null;
 if(redraw)liveRender();
}
function liveReset(redraw=true){
 const old=liveState;liveGeneration++;clearTimeout(old.timer);old.controller?.abort();
 liveState={...liveInitial(),interval:old.interval,ml:old.ml,sensitivity:old.sensitivity};
 if(redraw)liveRender();
}
function liveSchedule(){
 clearTimeout(liveState.timer);
 if(liveState.running&&!liveState.inFlight&&liveState.cursor<liveState.total)
   liveState.timer=setTimeout(()=>liveTick(3),liveState.interval);
}
async function liveTick(limit=3){
 if(liveState.inFlight||liveState.cursor>=liveState.total)return;
 const generation=liveGeneration, state=liveState;
 state.inFlight=true;state.error='';state.controller=new AbortController();liveRender();
 try{
  const q=new URLSearchParams({after:String(state.cursor),limit:String(limit),ml:state.ml?'1':'0',ml_sensitivity:state.sensitivity});
  const response=await fetch('/api/live/demo?'+q.toString(),{signal:state.controller.signal,cache:'no-store'});
  const payload=await response.json();
  if(!response.ok)throw Error(payload.error||'Не удалось получить новые операции.');
  if(generation!==liveGeneration)return;
  if(payload.source!=='synthetic'||payload.cursor<=state.cursor||payload.cursor>payload.total||!Array.isArray(payload.event_ids)||!Array.isArray(payload.new_ids)||!payload.result?.transactions)throw Error('Некорректный ответ источника.');
  state.cursor=payload.cursor;state.total=payload.total;state.historyCount=payload.history_count;
  state.snapshot=payload.result;state.eventIds=payload.event_ids;state.newIds=payload.new_ids;
  state.lastReceived=new Date();
  if(!state.selected){
   const incoming=payload.result.transactions.filter(t=>payload.new_ids.includes(t.id));
   state.selected=incoming.sort((a,b)=>b.score-a.score)[0]?.id||'';
  }
  if(state.cursor>=state.total)state.running=false;
 }catch(e){
  if(generation!==liveGeneration)return;
  if(e.name!=='AbortError'){state.error=e.message||'Ошибка соединения.';state.running=false;}
 }finally{
  if(generation===liveGeneration){state.inFlight=false;state.controller=null;liveRender();liveSchedule();}
 }
}
function liveStart(){
 if(liveState.inFlight||liveState.cursor>=liveState.total)return;
 liveState.running=true;liveTick(3);
}
function liveTransactions(){
 if(!liveState.snapshot)return [];
 const lookup=new Map(liveState.snapshot.transactions.map(t=>[t.id,t]));
 return liveState.eventIds.map(id=>lookup.get(id)).filter(Boolean);
}
const liveId=id=>String(id).replace(/^(ACC|TX)_([0-9a-f]{32})$/,(_,k,v)=>k+'-'+parseInt(v,16).toString().padStart(3,'0'));
function liveDetail(t){
 if(!t)return '<div class="live-empty">'+sym('investigation')+'<h3>Выберите операцию</h3><p class="muted">Здесь появятся объяснение оценки и факторы риска.</p></div>';
 const context=t.amount_context,ml=t.ml_explanation;
 return '<div class="card-head"><div><p class="eyebrow">ВЫБРАННАЯ ОПЕРАЦИЯ</p><h2>'+esc(liveId(t.id))+'</h2></div>'+tag(t.level)+'</div>'+
 '<div class="live-detail-total"><strong>'+cash(t.amount,t.currency)+'</strong><span class="risknum '+t.level+'">'+t.score+'<small class="muted">/100</small></span></div>'+
 '<p class="muted live-accounts">'+esc(liveId(t.sender))+' → '+esc(liveId(t.recipient))+' · '+esc(t.time)+'</p>'+
 bar(t.score,t.level)+
 '<div class="live-factor-row"><span>По правилам</span><b>'+t.score_breakdown.rules_only+'</b></div><div class="live-factor-row"><span>Фактический вклад ML</span><b>+'+t.score_breakdown.ml_effect+'</b></div>'+
 (context?.baseline!==null&&context?.baseline!==undefined?'<div class="live-factor-row"><span>Сравнение суммы с профилем</span><b>'+nfmt(context.ratio)+'×</b></div>':'')+
 '<h3 class="section-gap">Почему такая оценка?</h3><div class="reasons-list">'+t.reasons.map(r=>'<div class="reason-card">'+esc(r)+'</div>').join('')+'</div>'+
 '<p class="chart-note">'+(ml.status==='flagged'?'Isolation Forest выделил статистическую аномалию.':ml.status==='not_flagged'?'Isolation Forest не выделил статистическую аномалию.':'ML не применён.')+' Risk Score — приоритет ручной проверки.</p>'+
 '<div class="review-actions">'+btn('Открыть полный снимок в расследованиях','live-open',t.id,'primary')+'</div>';
}
function liveView(){
 const s=liveState,rows=liveTransactions(),medium=rows.filter(t=>t.level==='medium').length,high=rows.filter(t=>t.level==='high').length;
 const selected=rows.find(t=>t.id===s.selected);
 const filtered=rows.slice().reverse().filter(t=>s.filter==='all'||(s.filter==='attention'?t.score>=40:t.level==='high'));
 const maxPage=Math.max(1,Math.ceil(filtered.length/LIVE_PAGE_SIZE));s.listPage=Math.max(1,Math.min(s.listPage,maxPage));
 const visible=filtered.slice((s.listPage-1)*LIVE_PAGE_SIZE,s.listPage*LIVE_PAGE_SIZE),done=s.cursor>=s.total;
 const stateText=s.error?'Ошибка · можно повторить':done?'Сценарий завершён':s.inFlight?'Обрабатываем пакет…':s.running?'Поток активен':s.cursor?'На паузе':'Готово к запуску';
 const controls='<div class="live-controls"><div class="live-controls-start"><span class="tag '+(s.running||s.inFlight?'good':'off')+'">'+esc(stateText)+'</span>'+
 '<div class="live-buttons">'+(s.running?btn('Пауза','live-pause','','secondary'):('<button class="button primary" data-action="live-start" '+(s.inFlight||done?'disabled':'')+'>'+ (s.cursor?'Продолжить':'Запустить поток')+'</button>'))+
 '<button class="button secondary" data-action="live-step" '+(s.running||s.inFlight||done?'disabled':'')+'>Одна операция</button>'+btn('Сбросить','live-reset','','ghost')+'</div></div>'+
 '<div class="live-settings"><label>Интервал между пакетами<select class="field" id="live-interval">'+[2000,5000,10000].map(n=>'<option value="'+n+'" '+(s.interval===n?'selected':'')+'>'+n/1000+' сек.</option>').join('')+'</select></label>'+
 '<label class="live-ml"><input type="checkbox" id="live-ml" '+(s.ml?'checked ':'')+(s.cursor||s.inFlight?'disabled':'')+'> Isolation Forest</label>'+
 '<label>Чувствительность<select class="field" id="live-sensitivity" '+(!s.ml||s.cursor||s.inFlight?'disabled':'')+'>'+[['low','Низкая'],['standard','Стандартная'],['high','Высокая']].map(([k,v])=>'<option value="'+k+'" '+(s.sensitivity===k?'selected':'')+'>'+v+'</option>').join('')+'</select></label></div></div>';
 return header('Live Monitoring','Автоматическое поступление операций из учебного источника.', '<span class="tag good">'+sym('shield')+' Синтетические данные</span>')+
 '<section class="card live-hero">'+controls+
 '<div class="live-progress-meta"><span>Получено '+s.cursor+' из '+s.total+' операций сценария</span><span>'+ (s.lastReceived?'Последний пакет: '+esc(s.lastReceived.toLocaleTimeString('ru-RU')):'Ожидание запуска')+'</span></div><div class="live-progress"><span style="width:'+100*s.cursor/s.total+'%"></span></div>'+
 '<p class="chart-note">До 3 новых операций за один автоматический пакет. Перед каждой оценкой учитывается только история и уже полученные события. При появлении новых операций прежние оценки могут измениться.</p>'+
 (s.error?'<p role="alert" class="error">'+esc(s.error)+' · позиция потока сохранена; нажмите «Продолжить».</p>':'')+'</section>'+
 '<div class="grid4">'+metric('Получено в потоке',nfmt(rows.length),'transactions')+metric('Высокий риск',nfmt(high),'warning','red')+metric('Средний риск',nfmt(medium),'clock')+metric('История для анализа',nfmt(s.historyCount),'accounts')+'</div>'+
 '<div class="live-layout"><section class="card table-card"><div class="table-header live-table-head"><div><h2>Лента операций</h2><p class="muted">Оценки обновляются с каждым пакетом.</p></div><select class="field" id="live-filter" aria-label="Фильтр потока">'+[['all','Все'],['attention','Требуют проверки'],['high','Высокий риск']].map(([k,v])=>'<option value="'+k+'" '+(s.filter===k?'selected':'')+'>'+v+'</option>').join('')+'</select></div>'+
 (visible.length?'<div class="table-scroll"><table><thead><tr><th>Операция / время сценария</th><th>Счета</th><th>Сумма</th><th>Risk Score</th><th></th></tr></thead><tbody>'+visible.map(t=>'<tr class="'+(t.id===s.selected?'live-selected':'')+'"><td><b>'+esc(liveId(t.id))+'</b>'+(s.newIds.includes(t.id)?'<span class="live-new">NEW</span>':'')+'<br><small>'+esc(t.time)+'</small></td><td class="nowrap">'+esc(liveId(t.sender))+' → '+esc(liveId(t.recipient))+'</td><td class="amount">'+cash(t.amount,t.currency)+'</td><td>'+risk(t.score,t.level)+bar(t.score,t.level)+'</td><td>'+btn('Подробнее','live-detail',t.id,'ghost')+'</td></tr>').join('')+'</tbody></table></div>'+
 '<div class="table-footer"><span class="muted">'+filtered.length+' операций по фильтру</span><div class="pagination"><button class="button ghost compact" data-action="live-prev" '+(s.listPage<=1?'disabled':'')+'>←</button><span>'+s.listPage+' / '+maxPage+'</span><button class="button ghost compact" data-action="live-next" '+(s.listPage>=maxPage?'disabled':'')+'>→</button></div></div>':
 '<div class="live-empty">'+sym('transactions')+'<h3>'+(rows.length?'Нет операций по фильтру':'Поток ещё не запущен')+'</h3><p class="muted">'+(rows.length?'Выберите другой фильтр.':'Запустите симуляцию или получите одну операцию.')+'</p></div>')+
 '</section><section class="card live-detail">'+liveDetail(selected)+'</section></div>'+
 '<section class="card section-gap"><div class="card-head"><h2>Источник и интеграция</h2>'+sym('network')+'</div><div class="live-source-flow"><div><b>Учебный источник</b><small>Генерирует 120 событий</small></div><span>→</span><div><b>API ORBITRACE</b><small>Правила + ML + история</small></div><span>→</span><div><b>Очередь аналитика</b><small>Риск и объяснение</small></div></div><p class="chart-note">Полная автоматизация демонстрируется без настоящего банка. Для сторонних систем предусмотрен защищённый JSON endpoint <code>POST /api/integrations/analyze</code>; он отключён, пока администратор не настроит ключ. ORBITRACE не выполняет платежи и не принимает автоматических решений о блокировке.</p></section>';
}
function renderLive(){$('#main').innerHTML=liveView();}
function handleLiveAction(action,id){
 const s=liveState;
 switch(action){
  case 'live-start':liveStart();break;
  case 'live-pause':liveStop();break;
  case 'live-step':if(!s.running)liveTick(1);break;
  case 'live-reset':liveReset();break;
  case 'live-detail':s.selected=id;liveRender();break;
  case 'live-next':s.listPage++;liveRender();break;
  case 'live-prev':s.listPage--;liveRender();break;
  case 'live-open':
   if(!s.snapshot||!s.eventIds.includes(id)||busy)return;
   if(!confirm('Открыть синтетический снимок в основной рабочей области? Текущий набор и несохранённая разметка будут заменены.'))return;
   liveStop(false);originalIds.clear();
   setData(s.snapshot,'Live Monitoring · синтетический снимок',true);investigate(id);break;
 }
}
function handleLiveSetting(id,value,checked){
 const s=liveState;
 if(id==='live-interval'){s.interval=Number(value);liveSchedule();}
 else if(id==='live-filter'){s.filter=value;s.listPage=1;liveRender();}
 else if(id==='live-ml'&&!s.cursor&&!s.inFlight){s.ml=checked;liveRender();}
 else if(id==='live-sensitivity'&&!s.cursor&&!s.inFlight){s.sensitivity=value;}
}
