const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const payloads=JSON.parse(execFileSync('python',['-c',"import json; from live_stream import demo_snapshot; from app import validate_private; print(json.dumps([demo_snapshot(0,3,validate_private),demo_snapshot(3,3,validate_private),demo_snapshot(0,1,validate_private)]))"],{encoding:'utf8',maxBuffer:10*1024*1024}));
const elements=new Map();
function element(sel){if(!elements.has(sel))elements.set(sel,{handlers:{},addEventListener(k,f){this.handlers[k]=f},classList:{add(){},remove(){},toggle(){}},innerHTML:'',textContent:'',disabled:false,value:'standard',checked:true});return elements.get(sel);}
let requestCount=0,mockResponses=[payloads[0],payloads[1],payloads[2]];
const ctx=vm.createContext({document:{querySelector:element,querySelectorAll(){return []},addEventListener(){}},localStorage:{getItem:()=>1},URLSearchParams,AbortController,Date,console,setTimeout,clearTimeout,fetch:async(url)=>{
 requestCount++;assert(url.startsWith('/api/live/demo?'));return {ok:true,json:async()=>mockResponses.shift()};
},confirm:()=>true,location:{hash:'#overview'},history:{replaceState(){}},window:{scrollTo(){}}});
vm.runInContext(fs.readFileSync('static/live.js','utf8'),ctx);
vm.runInContext(fs.readFileSync('static/app.js','utf8').replace(/\nloadDemo\(\);\s*$/,''),ctx);
const run=src=>vm.runInContext(src,ctx);
(async()=>{
 run("page='live'; data={untouched:true}; renderLive()");
 assert(element('#main').innerHTML.includes('Запустить поток'));
 await run('liveTick(3)');
 assert.equal(run('liveState.cursor'),3);
 assert(run('data.untouched'));
 assert(element('#main').innerHTML.includes('Получено 3 из 120'));
 await run('liveTick(3)');
 assert.equal(run('liveState.cursor'),6);
 assert(run("liveTransactions().some(t=>t.score>=70)"));
 run("handleLiveSetting('live-filter','high',false)");
 assert(element('#main').innerHTML.includes('Высокий риск'));
 run("liveState.running=true; liveStop()");
 assert.equal(run('liveState.running'),false);
 run("liveReset()");
 assert.equal(run('liveState.cursor'),0);
 await run('liveTick(1)');
 assert.equal(run('liveState.cursor'),1);
 assert.equal(requestCount,3);
 // While a reset occurs during an outstanding request, its response is ignored.
 let resolveFetch;ctx.fetch=()=>new Promise(r=>{resolveFetch=r});
 const pending=run('liveTick(3)');
 run('liveReset()');
 resolveFetch({ok:true,json:async()=>payloads[1]});await pending;
 assert.equal(run('liveState.cursor'),0);
 assert(run('data.untouched'));
 // Navigate away: polling pauses and the previous dataset is preserved.
 run("liveState.running=true; page='live'; render=()=>{}; navigate('overview')");
 assert.equal(run("page"),"overview");
 assert.equal(run('liveState.running'),false);
 console.log('Live UI: server-driven stream, scores, filters, pause, step, reset, stale response protection, imported dataset preserved.');
})().catch(e=>{console.error(e);process.exitCode=1});
