const enc=new TextEncoder(), dec=new TextDecoder()
const buf=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))
const str=a=>Array.from(a,b=>String.fromCharCode(b)).join('')
let key, space, loaded=false, loading, syncing, again, account, delay
const logs=new Map(), sent=new Set()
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
 if(!/^[\w-]{43}$/.test(secret))throw Error('format')
 const raw=buf(secret)
 key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt'])
 const deck=JSON.parse(dec.decode(await asset('deck')))
 space='spr1-'+btoa(str(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)))).replace(/[^a-z0-9]/gi,'').slice(0,16)+'-'
 for(const id of Object.keys(localStorage))if(id.startsWith(space)){
  try{await absorb(id,localStorage.getItem(id))}catch{state.missing=true}
 }
 loaded=true
 return deck
}
let pending=new Set()
export async function save(row){
 if(!loaded)throw Error('locked')
 const uid=crypto.randomUUID(), id=space+uid
 row={...row,t:Date.now(),uid}
 const value=await seal(id,row)
 localStorage.setItem(id,value)
 logs.set(uid,row)
 if(account){pending.add(uid);state.status='저장 중';dispatchEvent(new Event('cloud'));clearTimeout(delay);delay=setTimeout(sync,250)}
}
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
 if(account)sync()
}
export function sdk(){
 if(window.puter)return Promise.resolve(window.puter)
 if(!loading)loading=new Promise((ok,fail)=>{
  const s=document.createElement('script')
  s.src='https://js.puter.com/v2/'
  s.onload=()=>window.puter?ok(window.puter):fail(Error('sdk'))
  s.onerror=()=>fail(Error('network'))
  document.head.append(s)
 }).catch(e=>{loading=null;throw e})
 return loading
}
function notify(status){state.status=status;dispatchEvent(new Event('cloud'))}
export async function connect(manual){
 const p=manual?window.puter:await sdk()
 if(manual)await p.auth.signIn({attempt_temp_user_creation:false})
 if(!p.auth.isSignedIn())throw Error('login')
 const user=await p.auth.getUser()
 if(!user.uuid||!user.username)throw Error('identity')
 if(localStorage['sp-user']&&localStorage['sp-user']!==user.uuid)throw Error('mismatch')
 localStorage['sp-user']=user.uuid
 account=user.uuid;state.name=user.username
 await sync()
}
export async function disconnect(){
 if(syncing)await syncing
 account=null;sent.clear();localStorage.removeItem('sp-user');state.name=''
 notify('기기 저장')
 if(window.puter)await window.puter.auth.signOut()
}
export async function sync(){
 if(!account)return
 if(syncing){again=true;return syncing}
 syncing=(async()=>{
  try{
   notify('동기화 중')
   const p=window.puter
   if(!p.auth.isSignedIn()||(await p.auth.getUser()).uuid!==account)throw Error('login')
   const remote=await p.kv.list(space+'*',true)
   if(!Array.isArray(remote))throw Error('list')
   for(const {key:id,value} of remote){
    if(!id.startsWith(space))continue
    if(!localStorage.getItem(id)){
     await absorb(id,value);localStorage.setItem(id,value)
    }else if(localStorage.getItem(id)!==value)throw Error('conflict')
    sent.add(id)
   }
   const missing=Object.keys(localStorage).filter(id=>id.startsWith(space)&&!sent.has(id))
   for(const id of missing){
    const val=localStorage.getItem(id)
    await p.kv.set(id,val)
    if(await p.kv.get(id)!==val)throw Error('verify')
    sent.add(id)
   }
   pending.clear()
   notify('동기화 완료')
  }catch{notify('동기화 재시도')}
 })()
 await syncing;syncing=null
 if(again){again=false;sync()}
}
addEventListener('online',sync)
document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync()})
setInterval(()=>{if(!document.hidden&&account)sync()},60000)
addEventListener('storage',async e=>{
 if(loaded&&e.key?.startsWith(space)&&e.newValue){
  await absorb(e.key,e.newValue);dispatchEvent(new Event('cloud'))
 }
})
