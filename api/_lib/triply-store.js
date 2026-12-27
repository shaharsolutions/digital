'use strict'
const {randomBytes,createHash,timingSafeEqual,scrypt}=require('node:crypto')
const {promisify}=require('node:util')
const M=require('./triply-model'),seed=require('./triply-seed')
const random=()=>randomBytes(24).toString('base64url')
const sha=s=>createHash('sha256').update(String(s)).digest('hex')
const same=(a,b)=>a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b))
function fail(message,status=400){throw Object.assign(new Error(message),{status})}
const conflict=()=>fail('השמירה נעצרה כי הנתונים השתנו בחלון נוסף. יש לפתוח את הטיול מחדש.',409)
const missing=()=>fail('הקישור אינו פעיל כרגע',404)
const hash=async(pass,salt=random())=>{
 if(typeof pass!=='string'||pass.length>256)fail('סיסמה לא תקינה')
 const key=await promisify(scrypt)(pass,salt,64,{N:131072,r:8,p:1,maxmem:192*1024*1024})
 return salt+'.'+key.toString('hex')
}
const matches=async(pass,h)=>h&&same(await hash(pass,h.split('.')[0]),h)
const now=()=>new Date().toISOString()
const one=async(db,sql,params=[])=>(await db.query(sql,params)).rows[0]
async function initialize(db){
 await db.query("SELECT pg_advisory_xact_lock(716290341)")
 await db.query('CREATE SCHEMA IF NOT EXISTS triply')
 await db.query('CREATE TABLE IF NOT EXISTS triply.migrations (version integer PRIMARY KEY)')
 if(await one(db,'SELECT version FROM triply.migrations WHERE version=1'))return
 for(const sql of [
  'CREATE TABLE triply.owner (id int PRIMARY KEY CHECK(id=1), password text, plans jsonb NOT NULL, rev int NOT NULL DEFAULT 1)',
  'CREATE TABLE triply.sessions (key text PRIMARY KEY, role text NOT NULL, expiry timestamptz NOT NULL)',
  'CREATE TABLE triply.attempts (key text PRIMARY KEY, n int NOT NULL, expiry timestamptz NOT NULL)',
  'CREATE TABLE triply.clients (id text PRIMARY KEY, doc jsonb NOT NULL)',
  'CREATE TABLE triply.trips (id text PRIMARY KEY, client text NOT NULL REFERENCES triply.clients(id), doc jsonb NOT NULL, token text UNIQUE NOT NULL, published jsonb, pass text, paused boolean NOT NULL DEFAULT false, expires text NOT NULL DEFAULT \'\', updated timestamptz NOT NULL DEFAULT now())',
  'CREATE TABLE triply.files (id text PRIMARY KEY, owner text NOT NULL REFERENCES triply.trips(id), mime text NOT NULL, data bytea NOT NULL)',
  'CREATE TABLE triply.versions (id bigserial PRIMARY KEY, trip text NOT NULL, doc jsonb NOT NULL, event text NOT NULL, created timestamptz DEFAULT now())',
  'CREATE INDEX triply_versions_t ON triply.versions(trip,id DESC)',
  'CREATE TABLE triply.backups (id bigserial PRIMARY KEY, created timestamptz DEFAULT now(), data jsonb NOT NULL)'
 ])await db.query(sql)
 await db.query('INSERT INTO triply.owner(id,plans) VALUES(1,$1)',[JSON.stringify(M.packages)])
 for(const client of seed.clients)await db.query('INSERT INTO triply.clients VALUES($1,$2)',[client.id,client])
 for(const {token,...t} of seed.trips){
   await db.query('INSERT INTO triply.trips(id,client,doc,token,published) VALUES($1,$2,$3,$4,$5)',[t.id,t.clientId,t,token,M.project(t)])
   await version(db,t,'פרסום לדוגמה')
 }
 await db.query('INSERT INTO triply.migrations VALUES(1)')
 await backup(db)
}
async function backup(db,force=false){
 if(!force&&await one(db,"SELECT id FROM triply.backups WHERE created>now()-interval '24 hours' LIMIT 1"))return
 await db.query(`INSERT INTO triply.backups(data) SELECT jsonb_build_object(
  'clients',(SELECT jsonb_agg(doc) FROM triply.clients),
  'trips',(SELECT jsonb_agg(to_jsonb(t)) FROM triply.trips t),
  'plans',(SELECT plans FROM triply.owner))`)
 await db.query("DELETE FROM triply.backups WHERE created<now()-interval '35 days'")
}
async function version(db,t,event){
 await db.query('INSERT INTO triply.versions(trip,doc,event) VALUES($1,$2,$3)',[t.id,t,event])
}
function present(row){
 return {...row.doc,link:{token:row.token,paused:row.paused,protected:!!row.pass,expires:row.expires,live:!!row.published,updated:row.updated}}
}
async function read(db,id,lock=false){
 const row=await one(db,'SELECT * FROM triply.trips WHERE id=$1'+(lock?' FOR UPDATE':''),[id])
 if(!row)missing()
 return row
}
async function dashboard(db){
 const {plans,rev}=await one(db,'SELECT plans,rev FROM triply.owner')
 const clients=(await db.query('SELECT doc FROM triply.clients')).rows.map(r=>r.doc)
 const trips=(await db.query(`SELECT doc-'days'-'spare'-'transit'-'documents'-'album'-'contracts'-'greeting'-'call'-'packing'-'preferences' AS doc, token,paused,expires,pass,updated,(published IS NOT NULL) as published FROM triply.trips ORDER BY updated DESC`)).rows.map(present)
 const last=(await one(db,'SELECT created FROM triply.backups ORDER BY id DESC LIMIT 1'))?.created
 return {trips,clients,plans,rev,last}
}
function validId(s){return typeof s==='string'&&/^[A-Za-z0-9_-]{8,75}$/.test(s)}
function validatePlans(plans){
 if(!Array.isArray(plans)||plans.length!==3)fail('נדרשות שלוש חבילות')
 for(const [i,p] of plans.entries()){
  if(p.name!==M.packages[i].name||![p.regular,p.launch,p.limit,p.rounds].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=1000000)||p.limit<1||p.limit>90||!Array.isArray(p.features)||p.features.some(k=>!Object.hasOwn(M.featureNames,k)))fail('יש לבדוק את המחירים, סבבי התיקון ומגבלות הימים (1 עד 90)')
 }
}
function receipts(input){
 if(input.receipts===undefined)return {}
 if(!Array.isArray(input.receipts)||input.receipts.length>180)fail('רשימת תשלומים לא תקינה')
 let paid=0,paidOn=''
 const receipts=input.receipts.map(r=>{
   const cents=Math.round(+r.paid*100)
   if(!Number.isSafeInteger(cents)||cents<0||cents>1000000000||Math.abs(+r.paid*100-cents)>.0001)fail('יש להזין סכום תקין בשקלים, עד שתי ספרות אחרי הנקודה')
   if((cents||r.paidOn)&&!M.isDate(r.paidOn))fail('נדרש תאריך תקין לתשלום')
   if(cents&&r.paidOn>paidOn)paidOn=r.paidOn
   paid+=cents
   return {paid:r.paid===''?'':r.paid,paidOn:r.paidOn}
 })
 return {receipts,paid:paid/100,paidOn}
}
function draft(old,input,config,client){
 if(!validId(input.id)||!validId(client.id)||!M.stages.includes(input.status))fail('פרטי טיול לא תקינים')
 if(input.rev!==(old?.rev||0))conflict()
 const name=input.plan
 const selected=config.find(p=>p.name===name)
 if(!selected)fail('יש לבחור חבילה')
 const contracts={...old?.contracts,[name]:old?.contracts?.[name]||selected}
 if(!Array.isArray(input.days)||input.days.length>90||!Array.isArray(input.transit)||!Array.isArray(input.tasks)||input.days.some(d=>!Array.isArray(d?.items)||!Array.isArray(d?.alt)))fail('מבנה המסלול אינו תקין')
 if(!Number.isInteger(+input.used)||+input.used<0||![input.price,input.paid].every(v=>Number.isFinite(+v)&&+v>=0))fail('יש לבדוק את הסכומים וסבבי התיקון')
 if(Buffer.byteLength(JSON.stringify(input))>450000)fail('הטיול גדול מדי. קצרו את הטקסט או מספר הפעילויות.')
 const {link,token,pass,password,...rest}=input
 return {...rest,...receipts(input),clientId:client.id,sample:!!client.sample,terms:contracts[name],contracts,
   rev:(old?.rev||0)+1,liveRev:old?.liveRev||0,created:old?.created||now(),status:!old?.liveRev&&input.status==='פורסם'?'בהכנה':input.status}
}
async function save(db,{trip,client}){
 const old=await one(db,'SELECT * FROM triply.trips WHERE id=$1 FOR UPDATE',[trip.id])
 const existed=await one(db,'SELECT doc FROM triply.clients WHERE id=$1 FOR UPDATE',[client.id])
 if((existed?.doc.rev||0)!==(client.rev||0))conflict()
 if(old&&old.client!==client.id&&old.published)fail('כדי להעביר טיול שפורסם ללקוח אחר יש לשכפל אותו')
 const c={id:client.id,name:M.clean(client.name,160),phone:M.clean(client.phone,70),email:M.clean(client.email,180),sample:!!existed?.doc.sample,rev:client.rev||0}
 const t=draft(old?.doc,trip,(await one(db,'SELECT plans FROM triply.owner')).plans,c)
 if(!existed||['name','phone','email'].some(k=>c[k]!==existed.doc[k])){
  c.rev++
  if(existed)await db.query('UPDATE triply.clients SET doc=$2 WHERE id=$1',[c.id,c])
  else await db.query('INSERT INTO triply.clients VALUES($1,$2)',[c.id,c])
 }
 if(old){
  await db.query(`UPDATE triply.trips SET doc=$2,client=$3,paused=paused OR $4,updated=now() WHERE id=$1`,[t.id,t,c.id,t.status===M.stages[6]])
 }else await db.query('INSERT INTO triply.trips(id,client,doc,token) VALUES($1,$2,$3,$4)',[t.id,c.id,t,random()])
 await version(db,t,'טיוטה')
 await backup(db)
 return {trip:present(await read(db,t.id)),client:c}
}
async function storeFile(db,owner,buf,mime){
 const id=randomBytes(20).toString('hex')
 await db.query('INSERT INTO triply.files(id,owner,mime,data) VALUES($1,$2,$3,$4)',[id,owner,mime,buf])
 return id
}
async function operate(db,b){
 const {a,id}=b
 if(a==='list')return dashboard(db)
 if(a==='config'){
   validatePlans(b.plans)
   if(!await one(db,'UPDATE triply.owner SET plans=$1,rev=rev+1 WHERE rev=$2 RETURNING rev',[JSON.stringify(b.plans),b.rev]))conflict()
   await backup(db,true);return dashboard(db)
 }
 if(a==='backup'){await backup(db,true);return {ok:true}}
 if(a==='save')return save(db,b)
 const row=await read(db,id,true),t=row.doc
 if(a==='read')return {trip:present(row),client:(await one(db,'SELECT doc FROM triply.clients WHERE id=$1',[row.client])).doc}
 if(a==='history')return {history:(await db.query("SELECT id,created,event,doc->>'rev' AS rev,doc->>'destination' AS destination FROM triply.versions WHERE trip=$1 AND (event<>'טיוטה' OR id IN (SELECT id FROM triply.versions WHERE trip=$1 ORDER BY id DESC LIMIT 30)) ORDER BY id DESC",[id])).rows}
 if(a==='upload'){
  if(typeof b.data!=='string'||b.data.length>3900000)fail('מגבלת ההעלאה היא 2.8MB לקובץ')
  const buf=Buffer.from(b.data,'base64'),mime=b.mime
  if(!((mime==='image/webp'&&buf.toString('ascii',0,4)==='RIFF'&&buf.toString('ascii',8,12)==='WEBP')||(mime==='application/pdf'&&buf.toString('ascii',0,5)==='%PDF-')))fail('מותר להעלות תמונה או PDF בלבד')
  return {file:await storeFile(db,id,buf,mime)}
 }
 if(b.rev!==t.rev)conflict()
 if(a==='duplicate'){
  const next=random()
  const copy={...t,id:next,rev:1,liveRev:0,created:now(),status:'בהכנה',price:t.price,paid:0,receipts:[],paidOn:'',used:0,due:'',notes:'',call:'',documents:[],tasks:[],aiPending:false}
  await db.query('INSERT INTO triply.trips(id,client,doc,token) VALUES($1,$2,$3,$4)',[next,row.client,copy,random()])
  let body=JSON.stringify(copy)
  const ids=[...new Set(body.match(/asset:[a-f0-9]{40}/g)||[])]
  for(const ref of ids){
    const r=await one(db,"SELECT data,mime FROM triply.files WHERE owner=$1 AND id=$2 AND mime='image/webp'",[id,ref.slice(6)])
    if(r)body=body.replaceAll(ref,'asset:'+await storeFile(db,next,r.data,r.mime))
  }
  const result=JSON.parse(body)
  await db.query('UPDATE triply.trips SET doc=$2 WHERE id=$1',[next,result])
  await version(db,result,'שכפול')
  await backup(db)
  return {trip:present(await read(db,next))}
 }
 if(a==='restore'){
  const snap=await one(db,'SELECT doc FROM triply.versions WHERE id=$1 AND trip=$2',[b.version,id])
  if(!snap)missing()
  const doc={...snap.doc,clientId:row.client,rev:t.rev+1,liveRev:t.liveRev,status:'בתיקונים',paid:t.paid,paidOn:t.paidOn,receipts:t.receipts,price:t.price,used:t.used,notes:t.notes,tasks:t.tasks,documents:t.documents}
  await db.query('UPDATE triply.trips SET doc=$2,updated=now() WHERE id=$1',[id,doc])
  await version(db,doc,'שחזור לטיוטה')
 }else if(a==='publish'){
  const issue=M.check(t)
  if(issue)fail(issue)
  if(!(await one(db,'SELECT doc FROM triply.clients WHERE id=$1',[row.client])).doc.name)fail('חסר שם לקוח')
  t.rev++;t.liveRev=t.rev;t.status='פורסם'
  const visible=M.project(t)
  for(const key of M.media(visible))if(!await one(db,"SELECT id FROM triply.files WHERE owner=$1 AND id=$2 AND mime='image/webp'",[id,key]))fail('אחת התמונות אינה זמינה לטיול הזה')
  await db.query('UPDATE triply.trips SET published=$2,doc=$3,updated=now() WHERE id=$1',[id,visible,t])
  await version(db,t,'פרסום')
 }else if(a==='access'){
   let {pass,paused,token,expires}=row
   switch(b.op){
    case 'rotate':token=random();break
    case 'pause':paused=true;break
    case 'resume':paused=false;break
    case 'expire':if(b.expires&&!M.isDate(b.expires))fail('תאריך תפוגה לא תקין');expires=b.expires||'';break
    case 'clear':pass=null;break
    case 'protect':if(typeof b.password!=='string'||b.password.trim().length<8)fail('נדרשים לפחות 8 תווים');pass=await hash(b.password);break
    default:fail('פעולה לא מוכרת')
   }
   await db.query('UPDATE triply.trips SET token=$2,pass=$3,expires=$4,paused=$5 WHERE id=$1',[id,token,pass,expires,paused])
   await db.query('DELETE FROM triply.sessions WHERE role=$1',['guest:'+row.token])
 }else fail('פעולה לא מוכרת')
 await backup(db)
 return {trip:present(await read(db,id))}
}
module.exports={initialize,operate,random,sha,hash,matches,one,fail,missing,same}
