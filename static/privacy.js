"use strict";
const privacyAliases={"id": ["transaction_id", "transactionid", "tx_id", "txid", "id", "transaction", "ид_операции", "id_операции", "номер_операции"], "sender": ["sender_account", "sender_account_id", "sender_id", "sender", "from_account", "from_account_id", "from_id", "from", "account_from", "source_account", "source_account_id", "source", "payer", "payer_id", "отправитель", "счет_отправителя", "счёт_отправителя"], "recipient": ["recipient_account", "recipient_account_id", "recipient_id", "recipient", "receiver_account", "receiver_account_id", "receiver_id", "receiver", "to_account", "to_account_id", "to_id", "to", "account_to", "target_account", "target_account_id", "target", "destination", "destination_account", "payee", "payee_id", "beneficiary", "получатель", "счет_получателя", "счёт_получателя"], "amount": ["amount", "transaction_amount", "amount_kzt", "sum", "value", "payment_amount", "amount_tenge", "сумма", "сумма_операции"], "time": ["timestamp", "transaction_timestamp", "transaction_time", "transaction_date", "datetime", "date_time", "date", "time", "created_at", "operation_date", "operation_time", "дата", "время", "дата_время"], "type": ["transaction_type", "operation_type", "payment_type", "type", "kind", "тип", "тип_операции"], "status": ["status", "transaction_status", "payment_status", "operation_status", "статус"], "geo": ["recipient_region", "receiver_region", "destination_region", "recipient_country", "receiver_country", "destination_country", "to_country", "to_region", "recipient_city", "receiver_city", "destination_city", "region", "country", "city", "география", "регион_получателя", "страна_получателя", "город_получателя"], "currency": ["currency", "currency_code", "ccy", "валюта"], "created": ["sender_created_at", "sender_account_created_at", "sender_opened_at", "account_created_at", "account_open_date", "дата_открытия_счета"]};
const privacyRequired=['id','sender','recipient','amount','time'];
function privacyParse(raw,sep){
 const rows=[];let row=[],v='',quoted=false,closed=false;
 for(let i=0;i<raw.length;i++){const c=raw[i];if(quoted){if(c==='"'){if(raw[i+1]==='"'){v+='"';i++}else{quoted=false;closed=true}}else v+=c;continue}
 if(c===sep||c==='\n'||c==='\r'){row.push(v);v='';closed=false;if(c!==sep){if(c==='\r'&&raw[i+1]==='\n')i++;if(row.some(x=>x!==''))rows.push(row);row=[]}continue}
 if(closed)throw Error('Некорректные кавычки CSV.');if(c==='"'){if(v)throw Error('Некорректные кавычки CSV.');quoted=true}else v+=c;
 }if(quoted)throw Error('Незакрытые кавычки CSV.');row.push(v);if(row.some(x=>x!==''))rows.push(row);return rows;
}
function privacyRows(raw){let best=null;for(const sep of [',',';','\t']){try{const r=privacyParse(raw.replace(/^\uFEFF/,''),sep);if(r.length&&(!best||r[0].length>best[0].length))best=r}catch{}}if(!best||best[0].length<2)throw Error('Не удалось определить формат CSV.');return best;}
function privacyPrepare(raw,mapping={}){
 const [headers,...rows]=privacyRows(raw);const norm=s=>s.trim().toLowerCase().replace(/[^\p{L}\p{N}_]+/gu,'_').replace(/^_+|_+$/g,'');
 if(new Set(headers).size!==headers.length||!rows.length||rows.length>10000)throw Error('Проверьте заголовки и количество строк (1–10 000).');
 const fields={};for(const [k,aliases] of Object.entries(privacyAliases)){const i=mapping[k]?headers.indexOf(mapping[k]):aliases.map(a=>headers.findIndex(h=>norm(h)===a)).find(i=>i>=0);if(i>=0)fields[k]=i;}
 if(privacyRequired.some(k=>!(k in fields))||new Set(Object.values(fields)).size!==Object.keys(fields).length){const e=Error('Выберите разные колонки для обязательных полей.');e.headers=headers;throw e;}
 const maps={account:new Map(),id:new Map(),geo:new Map(),currency:new Map()};const original=new Map();
 const token=(kind,v,prefix)=>{const m=maps[kind];if(!m.has(v)){const bytes=crypto.getRandomValues(new Uint8Array(16));m.set(v,prefix+Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join(''));}return m.get(v)};
 const keys=Object.keys(fields);const q=v=>'"'+String(v).replace(/"/g,'""')+'"';const out=[keys.join(',')];
 for(const [i,row] of rows.entries()){
 if(row.length!==headers.length)throw Error('Строка '+(i+2)+': неверное число колонок.');
 const vals=keys.map(k=>{let v=row[fields[k]].trim();if(!v){if(privacyRequired.includes(k))throw Error('Строка '+(i+2)+': пустое обязательное поле.');return ''}
 if(k==='id'){if(maps.id.has(v))throw Error('Повторяется ID транзакции.');const t=token('id',v,'TX_');original.set(t,v);return t}
 if(k==='sender'||k==='recipient')return token('account',v,'ACC_');
 if(k==='geo')return token('geo',v.toLowerCase(),'GEO_');
 if(k==='type'||k==='status')return /refund|chargeback|reversal|возврат|возвращен|возвращён|сторно/i.test(v)?'refund':'other';
 if(k==='currency'){v=v.toUpperCase();if(!/^[A-Z]{3}$/.test(v))throw Error('Строка '+(i+2)+': ожидается трёхбуквенный код валюты.');return v}
 if(k==='amount'&&!/^[0-9.,+\- \u00a0\u202f]+$/.test(v))throw Error('Строка '+(i+2)+': неверная сумма.');
 if((k==='time'||k==='created')&&!/^[0-9TtZz:.,+\- /]+$/.test(v))throw Error('Строка '+(i+2)+': неверная дата.');return v;});out.push(vals.map(q).join(','));}
 return {csv:out.join('\n'),mapping:Object.fromEntries(keys.map(k=>[k,k])),original};
}
