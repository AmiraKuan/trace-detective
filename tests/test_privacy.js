const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict'),crypto=require('node:crypto').webcrypto;
const ctx=vm.createContext({crypto});vm.runInContext(fs.readFileSync('static/privacy.js','utf8'),ctx);
ctx.raw='id;sender;recipient;amount;time;geo;status;name\n1;Alice;Bob;100;2026-01-01;Paris;refund;SECRET\n2;Bob;Alice;100;2026-01-02;Paris;done;SECRET';
const p=vm.runInContext('privacyPrepare(raw)',ctx);assert(!/Alice|Bob|Paris|SECRET/.test(p.csv));const r=p.csv.split('\n').map(x=>x.split(','));assert.equal(r[1][2],r[2][1]);assert.equal(r[1][1],r[2][2]);assert.equal(r[1][6],r[2][6]);assert.equal(p.original.size,2);assert.notEqual(p.csv,vm.runInContext('privacyPrepare(raw).csv',ctx));console.log('Privacy checks passed');
// Multiple CSV schemas and separators, shared account mapping and exact duplicate.
ctx.files=[
 {raw:'id,sender,recipient,amount,time,private\n1,Alice,Bob,100,2026-01-01 10:00,SECRET\n2,Bob,Carol,99,2026-01-01 10:05,SECRET'},
 {raw:'tx;from;to;sum;date;secret\n2;Bob;Carol;99;2026-01-01 10:05;NEVER SEND\n3;Carol;Alice;98;2026-01-01 10:10;NEVER SEND',mapping:{id:'tx'}}
];
const merged=vm.runInContext('privacyPrepareBatch(files)',ctx);
assert.equal(merged.total,4);assert.equal(merged.unique,3);assert.equal(merged.duplicates,1);
assert(!/Alice|Bob|Carol|SECRET|NEVER SEND|private/.test(merged.csv));
const rows=merged.csv.split('\n').map(x=>x.split(','));
assert.equal(rows[1][2],rows[2][1]);assert.equal(rows[2][2],rows[3][1]);assert.equal(rows[3][2],rows[1][1]);
assert.equal(merged.original.size,3);
ctx.files[1].raw=ctx.files[1].raw.replace(';99;',';990;');
assert.throws(()=>vm.runInContext('privacyPrepareBatch(files)',ctx),/данные различаются/);
ctx.duplicate=ctx.raw+'\n1;Alice;Bob;100;2026-01-01;Paris;refund;SECRET';
assert.throws(()=>vm.runInContext('privacyPrepare(duplicate)',ctx),/внутри файла/);
console.log('Batch import checks passed');
