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
// Import limits apply to the entire batch, not to each file independently.
const PRIVATE_MAX_ROWS=50000, PRIVATE_MAX_BYTES=25*1024*1024, PRIVATE_MAX_FILES=20;
function privacyMapping(headers,mapping={}){
 const norm=s=>s.trim().toLowerCase().replace(/[^\p{L}\p{N}_]+/gu,'_').replace(/^_+|_+$/g,'');
 const fields={};for(const [k,aliases] of Object.entries(privacyAliases)){const i=mapping[k]?headers.indexOf(mapping[k]):aliases.map(a=>headers.findIndex(h=>norm(h)===a)).find(i=>i>=0);if(i>=0)fields[k]=i;}
 if(new Set(headers).size!==headers.length)throw Error('Заголовки CSV повторяются.');
 if(privacyRequired.some(k=>!(k in fields))||new Set(Object.values(fields)).size!==Object.keys(fields).length){const e=Error('Выберите разные колонки для обязательных полей.');e.headers=headers;throw e;}
 return fields;
}
function privacyPrepareBatch(files,onProgress=()=>{}){
 if(!files.length||files.length>PRIVATE_MAX_FILES)throw Error('Выберите от 1 до 20 CSV-файлов.');
 const maps={account:new Map(),id:new Map(),geo:new Map()};const original=new Map(),seen=new Map(),allKeys=new Set(),records=[];
 let total=0,duplicates=0;
 const token=(kind,v,prefix)=>{const m=maps[kind];if(!m.has(v)){const bytes=crypto.getRandomValues(new Uint8Array(16));m.set(v,prefix+Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join(''));}return m.get(v)};
 for(const [fileIndex,file] of files.entries()){
  const prefix='Файл '+(fileIndex+1)+': ';
  let headers,rows,fields;
  try{[headers,...rows]=privacyRows(file.raw);fields=privacyMapping(headers,file.mapping||{});}catch(e){e.fileIndex=fileIndex;e.message=prefix+e.message;throw e;}
  if(!rows.length)throw Error(prefix+'нет транзакций.');
  for(const k of Object.keys(fields))allKeys.add(k);
  const fileIds=new Set();
  for(const [i,row] of rows.entries()){
   total++;if(total>PRIVATE_MAX_ROWS)throw Error('Максимум 50 000 строк суммарно, до удаления дубликатов.');
   const err=msg=>{throw Error(prefix+'строка '+(i+2)+': '+msg)};
   if(row.length!==headers.length)err('неверное число колонок.');
   const vals={};
   for(const k of Object.keys(fields)){
    let v=row[fields[k]].trim();if(!v){if(privacyRequired.includes(k))err('пустое обязательное поле.');continue;}
    if(['id','sender','recipient'].includes(k)&&v.length>160)err('слишком длинный идентификатор.');
    if(k==='currency'){v=v.toUpperCase();if(!/^[A-Z]{3}$/.test(v))err('ожидается трёхбуквенный код валюты.');}
    if(k==='amount'&&!/^[0-9.,+\- \u00a0\u202f]+$/.test(v))err('неверная сумма.');
    if((k==='time'||k==='created')&&!/^[0-9TtZz:.,+\- /]+$/.test(v))err('неверная дата.');
    if(k==='geo')v=v.toLowerCase();
    // Compare original analytical columns locally, before any transformation.
    vals[k]=v;
   }
   if(fileIds.has(vals.id))err('повторяется ID транзакции внутри файла.');
   fileIds.add(vals.id);
   const signature=JSON.stringify(Object.keys(privacyAliases).map(k=>vals[k]||''));
   if(seen.has(vals.id)){
    if(seen.get(vals.id)!==signature)err('одинаковый ID в разных файлах, но данные различаются. Исправьте конфликт.');
    duplicates++;continue;
   }
   seen.set(vals.id,signature);
   const out={...vals};
   out.id=token('id',vals.id,'TX_');original.set(out.id,vals.id);
   for(const k of ['sender','recipient'])out[k]=token('account',vals[k],'ACC_');
   if(vals.geo)out.geo=token('geo',vals.geo,'GEO_');
   for(const k of ['type','status'])if(vals[k])out[k]=/refund|chargeback|reversal|возврат|возвращен|возвращён|сторно/i.test(vals[k])?'refund':'other';
   records.push(out);
  }
  onProgress(fileIndex+1,files.length);
 }
 const keys=Object.keys(privacyAliases).filter(k=>allKeys.has(k)),q=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
 return {csv:[keys.join(','),...records.map(r=>keys.map(k=>q(r[k])).join(','))].join('\n'),mapping:Object.fromEntries(keys.map(k=>[k,k])),original,total,duplicates,unique:records.length,files:files.length};
}
function privacyPrepare(raw,mapping={}){return privacyPrepareBatch([{raw,mapping}]);}
