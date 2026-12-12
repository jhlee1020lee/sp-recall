import {finalizeEvent,verifyEvent,getPublicKey} from './nostr.js'
const enc=new TextEncoder(), dec=new TextDecoder()
const buf=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))
const str=a=>Array.from(a,b=>String.fromCharCode(b)).join('')
let key, space, loaded=false, syncing, again, delay
const logs=new Map()
export const state={name:'',status:'기기 저장',missing:false}
export function all(){return [...logs.values()].sort((a,b)=>a.t-b.t||a.uid.localeCompare(b.uid))}
export async function asset(id){
 if(!/^[a-z]+\d*$/.test(id))throw Error('asset')
 const response=await fetch(id+'.bin',{cache:'no-cache'})
 if(!response.ok)throw Error('fetch')
 return open(id,new Uint8Array(await response.arrayBuffer()))
}
async function open(id,cipher){
 return crypto.subtle.decrypt({name:'AES-GCM',iv:cipher.slice(0,12),additionalData:enc.encode(id)},key,cipher.slice(12))
}
async function seal(id,row){
 const iv=crypto.getRandomValues(new Uint8Array(12))
 const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(id)},key,enc.encode(JSON.stringify(row)))
 return btoa(str(iv)+str(new Uint8Array(ct)))
}
async function absorb(id,raw){
 const row=JSON.parse(dec.decode(await open(id,buf(raw))))
 if(id!==space+row.uid||!Number.isFinite(row.t)||!row.id||typeof row.uid!=='string')throw Error('data')
 logs.set(row.uid,row)
}
export async function unlock(secret){
 const raw=await identity(secret)
 key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt'])
 const deck=JSON.parse(dec.decode(await asset('deck')))
 space='spr1-'+btoa(str(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)))).replace(/[^a-z0-9]/gi,'').slice(0,16)+'-'
 for(const id of Object.keys(localStorage))if(id.startsWith(space)){
  try{await absorb(id,localStorage.getItem(id))}catch{state.missing=true}
 }
 await setup(raw)
 loaded=true
 return deck
}

export async function save(row){
 if(!loaded)throw Error('locked')
 const uid=crypto.randomUUID(), id=space+uid
 row={...row,t:Date.now(),uid}
 const value=await seal(id,row)
 localStorage.setItem(id,value)
 logs.set(uid,row)
 {state.status='저장 중';dispatchEvent(new Event('cloud'));clearTimeout(delay);delay=setTimeout(sync,250)}
}
export async function saveRun(id,data){localStorage.setItem(id,await seal(id,data))}
export async function readRun(id){try{return JSON.parse(dec.decode(await open(id,buf(localStorage.getItem(id)))))}catch{return null}}
export async function backup(){
 const rows={}
 for(const id of Object.keys(localStorage))if(id.startsWith(space))rows[id]=localStorage.getItem(id)
 return JSON.stringify({version:1,rows})
}
export async function restore(file){
 const data=JSON.parse(await file.text())
 const pairs=Object.entries(data.rows)
 if(data.version!==1||!pairs.length||pairs.some(([id])=>!id.startsWith(space)))throw Error('file')
 for(const [id,raw] of pairs){await absorb(id,raw);localStorage.setItem(id,raw)}
 sync()
}
const relays=['wss://nos.lol','wss://relay.primal.net','wss://relay.nostr.net']
let signer,pub,lastCheck=0
export async function identity(s){
 s=s.trim()
 if(/^[\w-]{43}$/.test(s))return buf(s)
 const id=s.toLowerCase().replace(/[\s-]/g,'')
 if(!/^[a-z0-9]{20}$/.test(id))throw Error('format')
 const res=await fetch('access.bin',{cache:'no-cache'})
 if(!res.ok)throw Error('fetch')
 const bytes=new Uint8Array(await res.arrayBuffer())
 const input=await crypto.subtle.importKey('raw',enc.encode(id),'PBKDF2',false,['deriveKey'])
 const wrapping=await crypto.subtle.deriveKey({name:'PBKDF2',salt:bytes.slice(0,16),iterations:600000,hash:'SHA-256'},input,{name:'AES-GCM',length:256},false,['decrypt'])
 return new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(16,28),additionalData:enc.encode('sp-v1')},wrapping,bytes.slice(28)))
}
async function setup(raw){
 const root=await crypto.subtle.importKey('raw',raw,'HKDF',false,['deriveBits'])
 signer=new Uint8Array(await crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt:enc.encode('recall.sync.v1'),info:enc.encode('signing only')},root,256))
 pub=getPublicKey(signer)
}
function notify(status){state.status=status;dispatchEvent(new Event('cloud'))}
const seen=new Map()
const peers=new Map()
function relay(url,filter,batch=[]){
 return new Promise((resolve,reject)=>{
  const ws=new WebSocket(url), rows=[],sub=crypto.randomUUID()
  const timer=setTimeout(()=>finish(false),10500)
  let ended=false
  function finish(ok){if(ended)return;ended=true;clearTimeout(timer);ws.close();if(ok)resolve(rows);else reject(Error('offline'))}
  ws.onclose=ws.onerror=()=>finish(false)
  ws.onopen=()=>{
   for(const ev of batch)ws.send(JSON.stringify(['EVENT',ev]))
   if(!batch.length)ws.send(JSON.stringify(['REQ',sub,filter]))
  }
  const acks=new Set()
  ws.onmessage=m=>{
   try{
    const [op,id,ev]=JSON.parse(m.data)
    if(op==='OK'&&batch.some(x=>x.id===id)){
     acks.add(id)
     if(acks.size===batch.length)ws.send(JSON.stringify(['REQ',sub,filter]))
    }
    if(id!==sub)return
    if(op==='EOSE')finish(true)
    if(op==='CLOSED')finish(false)
    if(op==='EVENT'&&ev.kind===30078&&ev.pubkey===pub&&ev.content.length<40000&&typeof ev.tags?.[0]?.[1]==='string'){
     const d=ev.tags[0][1]
     if(ev.tags[0][0]==='d'&&/^[a-f0-9-]{36}$/.test(d)&&
       (seen.get(ev.id)===ev.content&&seen.get(d)===ev.id||verifyEvent(ev)))rows.push(ev)
    }
   }catch{}
  }
 })
}
async function pull(url){
 const known=peers.get(url)||new Set()
 let until,remaining=true
 for(let i=0;i<25&&remaining;i++){
  const events=await relay(url,{authors:[pub],kinds:[30078],limit:200,...(until?{until}:{})})
  for(const ev of events){
   const uid=ev.tags[0][1],id=space+uid
   if(localStorage.getItem(id)===null){
    await absorb(id,ev.content);localStorage.setItem(id,ev.content)
   }
   if(localStorage.getItem(id)===ev.content){known.add(uid);seen.set(uid,ev.id);seen.set(ev.id,ev.content)}
  }
  if(events.length<200)remaining=false
  else until=Math.min(...events.map(e=>e.created_at))-1
 }
 peers.set(url,known)
 return url
}
async function upload(url,rows){
 const known=peers.get(url)
 const batch=rows.filter(r=>!known.has(r.uid)).slice(-6).map(r=>{
  const id=space+r.uid
  return finalizeEvent({kind:30078,created_at:Math.floor(r.t/1000),tags:[['d',r.uid]],content:localStorage.getItem(id)},signer)
 })
 if(batch.length){
  const found=await relay(url,{authors:[pub],kinds:[30078],'#d':batch.map(ev=>ev.tags[0][1])},batch)
  for(const ev of found)if(batch.some(sent=>sent.id===ev.id))known.add(ev.tags[0][1])
 }
 return rows.every(r=>known.has(r.uid))
}
export async function sync(){
 if(!loaded||!signer)return
 if(syncing){again=true;return syncing}
 syncing=(async()=>{
  try{
   notify('동기화 중')
   const online=(await Promise.allSettled(relays.map(pull))).filter(r=>r.status==='fulfilled').map(r=>r.value)
   if(!online.length)throw Error('offline')
   const rows=all()
   const done=(await Promise.allSettled(online.map(url=>upload(url,rows)))).filter(r=>r.value===true).length
   const left=online.some(url=>rows.filter(r=>!peers.get(url).has(r.uid)).length>0)
   if(left&&rows.length>6&&done<2){clearTimeout(delay);delay=setTimeout(sync,7000)}
   if(rows.length!==logs.size){again=true;return};notify(done>=2?'동기화 완료':done===1?'1곳에 저장됨':'동기화 재시도')
  }catch{notify('동기화 재시도')}
 })()
 await syncing;syncing=null;lastCheck=Date.now()
 if(again){again=false;sync()}
}
addEventListener('online',sync)
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&Date.now()-lastCheck>2500)sync()})
setInterval(()=>{if(!document.hidden&&loaded)sync()},55000)
addEventListener('storage',async e=>{
 if(loaded&&e.key?.startsWith(space)&&e.newValue){
  await absorb(e.key,e.newValue);dispatchEvent(new Event('cloud'))
 }
})

