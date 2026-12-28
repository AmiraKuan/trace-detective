const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict'),crypto=require('node:crypto').webcrypto;
const ctx=vm.createContext({crypto});vm.runInContext(fs.readFileSync('static/privacy.js','utf8'),ctx);
ctx.raw='id;sender;recipient;amount;time;geo;status;name\n1;Alice;Bob;100;2026-01-01;Paris;refund;SECRET\n2;Bob;Alice;100;2026-01-02;Paris;done;SECRET';
const p=vm.runInContext('privacyPrepare(raw)',ctx);assert(!/Alice|Bob|Paris|SECRET/.test(p.csv));const r=p.csv.split('\n').map(x=>x.split(','));assert.equal(r[1][2],r[2][1]);assert.equal(r[1][1],r[2][2]);assert.equal(r[1][6],r[2][6]);assert.equal(p.original.size,2);assert.notEqual(p.csv,vm.runInContext('privacyPrepare(raw).csv',ctx));console.log('Privacy checks passed');
