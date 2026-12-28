const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto').webcrypto;
const els=new Map();
function element(sel){
 if(!els.has(sel))els.set(sel,{handlers:{},addEventListener(k,f){this.handlers[k]=f},classList:{add(){},remove(){},toggle(){}},textContent:'',innerHTML:'',disabled:false,value:'standard',checked:true,close(){this.closed=true}});
 return els.get(sel);
}
const requests=[];
const context=vm.createContext({crypto,TextDecoder,TextEncoder,setTimeout,clearTimeout,document:{querySelector:element,querySelectorAll:()=>[],addEventListener(){}},localStorage:{getItem:()=>1},fetch:async(url,options)=>{requests.push(JSON.parse(options.body));return {ok:true,json:async()=>({stats:{count:3}})}},console});
vm.runInContext(fs.readFileSync('static/privacy.js','utf8'),context);
vm.runInContext(fs.readFileSync('static/app.js','utf8').replace(/\nloadDemo\(\);\s*$/,''),context);
vm.runInContext('setData=(r,n,d)=>{data=r;sourceName=n;isDemo=d}',context);
const file=(name,raw)=>({name,size:Buffer.byteLength(raw),arrayBuffer:async()=>new Uint8Array(Buffer.from(raw)).buffer});
(async()=>{
 context.files=[file('a.csv','id,sender,recipient,amount,time,secret\n1,Alice,Bob,100,2026-01-01,SECRET\n2,Bob,Carol,100,2026-01-02,SECRET'),file('b.csv','id;sender;recipient;amount;time\n2;Bob;Carol;100;2026-01-02\n3;Carol;Alice;100;2026-01-03')];
 await vm.runInContext('readFiles(files)',context);
 assert.equal(element('#analyze').disabled,false);
 assert(element('#file-label').textContent.includes('2 CSV'));
 await element('#analyze').handlers.click();
 assert.equal(requests.length,1);
 assert(!/Alice|Bob|Carol|SECRET/.test(requests[0].csv));
 assert.equal(vm.runInContext('batchSummary.duplicates',context),1);
 assert.equal(vm.runInContext('originalIds.size',context),3);
 assert(element('#upload-dialog').closed);
 assert.equal(element('#analyze').disabled,true);
 console.log('Multi-file UI handlers: read, anonymize, combine, submit, deduplicate and clear passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
