'use strict'
const {transaction}=require('./_lib/triply-db')
const {digest}=require('./_lib/triply-seed')
const {initialize,operate,one,sha,hash,matches,random,same,fail,missing}=require('./_lib/triply-store')
const {media,dateIL}=require('./_lib/triply-model')
const {provider,suggest}=require('./_lib/triply-ai')
const cookie=(role)=>role==='admin'?'__Host-triply':'__Host-triply-'+sha(role).slice(0,14)
function getKey(req,role){
 const prefix=cookie(role)+'='
 return sha((req.headers.cookie||'').split(/;\s*/).find(x=>x.startsWith(prefix))?.slice(prefix.length)||'')
}
function setCookie(res,role,token){
 res.setHeader('Set-Cookie',cookie(role)+'='+token+'; Path=/; Max-Age='+(token?43200:0)+'; Secure; HttpOnly; SameSite=Strict')
}
async function grant(db,res,role){
 const token=random()
 await db.query("INSERT INTO triply.sessions VALUES($1,$2,now()+interval '12 hours')",[sha(token),role])
 setCookie(res,role,token)
}
async function signed(db,req,role='admin'){
 return !!await one(db,'SELECT 1 FROM triply.sessions WHERE key=$1 AND role=$2 AND expiry>now()',[getKey(req,role),role])
}
async function rate(req,scope,limit){
 const ip=req.headers['x-vercel-forwarded-for']||req.headers['x-real-ip']||req.socket?.remoteAddress||'na'
 const n=await transaction(async db=>{
   await db.query('DELETE FROM triply.attempts WHERE expiry<=now()')
   await db.query('DELETE FROM triply.sessions WHERE expiry<=now()')
   return (await one(db,"INSERT INTO triply.attempts VALUES($1,1,now()+interval '10 minutes') ON CONFLICT(key) DO UPDATE SET n=triply.attempts.n+1 RETURNING n",[sha(scope+':'+ip)])).n
 })
 if(n>limit)fail('חרגתם ממספר הניסיונות. נסו שוב בעוד עשר דקות.',429)
}
async function auth(db,req,res,b){
 const owner=await one(db,'SELECT password FROM triply.owner FOR UPDATE')
 if(b.a==='setup'||b.a==='change'){
   if(typeof b.password!=='string'||b.password.trim().length<12)fail('בחרו סיסמה של 12 תווים לפחות')
   if(b.a==='setup'){
    if(owner.password||!same(sha(String(b.code||'').trim()),digest))fail('קוד הפעלה שגוי או שכבר נוצל',403)
   }else if(!await signed(db,req)||!await matches(b.current,owner.password))fail('הסיסמה הנוכחית אינה נכונה',403)
   await db.query('UPDATE triply.owner SET password=$1',[await hash(b.password)])
   await db.query("DELETE FROM triply.sessions WHERE role='admin'")
 }else if(!await matches(b.password,owner.password))fail('פרטי הכניסה שגויים',403)
 await grant(db,res,'admin');return {ok:true}
}
async function available(db,req,res,b){
 const token=b.token
 if(typeof token!=='string'||!/^[a-zA-Z0-9_-]{32}$/.test(token))missing()
 const row=await one(db,'SELECT id,published,pass FROM triply.trips WHERE token=$1 AND NOT paused AND published IS NOT NULL AND (expires=\'\' OR expires>=$2)',[token,dateIL()])
 if(!row)missing()
 const role='guest:'+token
 if(row.pass&&!await signed(db,req,role)){
  if(!b.password)fail('נדרשת סיסמה',401)
  if(!await matches(b.password,row.pass))fail('הסיסמה אינה נכונה',403)
  await grant(db,res,role)
 }
 if(b.a==='file'){
   if(!media(row.published).includes(b.file))missing()
   return asset(db,b.file,row.id)
 }
 return {site:row.published}
}
async function asset(db,file,owner){
 if(typeof file!=='string'||!/^[a-f0-9]{40}$/.test(file))missing()
 const item=await one(db,'SELECT data,mime FROM triply.files WHERE id=$1'+(owner?" AND owner=$2 AND mime='image/webp'":''),owner?[file,owner]:[file])
 if(!item)missing()
 return item
}
let ready
module.exports=async function handler(req,res){
 res.setHeader('Cache-Control','private, no-store, max-age=0')
 res.setHeader('Vercel-CDN-Cache-Control','no-store')
 res.setHeader('X-Robots-Tag','noindex, nofollow, noarchive')
 res.setHeader('X-Content-Type-Options','nosniff')
 res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'; sandbox")
 res.setHeader('Referrer-Policy','no-referrer')
 try{
  if(process.env.VERCEL_ENV==='preview')missing()
  const get=req.method==='GET'
  if(!get&&(req.method!=='POST'||req.headers.origin!=='https://shaharsolutions.com'||!/^application\/json\b/i.test(req.headers['content-type']||'')))fail('בקשה לא מורשית',403)
  const b=get?req.query:req.body||{}
  const a=b.a||(get?'session':'')
  if(get&&!['session','file'].includes(a))fail('יש להשתמש ב־POST',405)
  if(!ready)ready=transaction(initialize).catch(err=>{ready=null;throw err})
  await ready
  if(['login','setup','change'].includes(a))await rate(req,'auth',12)
  if(a==='view'&&b.password)await rate(req,'guest',14)
  let result=await transaction(async db=>{
    if(a==='session')return {authenticated:await signed(db,req),setup:!(await one(db,'SELECT password IS NOT NULL AS ok FROM triply.owner')).ok}
    if(['login','setup','change'].includes(a))return auth(db,req,res,b)
    if(a==='weather'||a==='view'||a==='file'&&b.token)return available(db,req,res,b)
    if(!await signed(db,req))fail('יש להתחבר מחדש',401)
    if(a==='file')return asset(db,b.file)
    if(a==='logout'){
      await db.query('DELETE FROM triply.sessions WHERE key=$1',[getKey(req,'admin')]);setCookie(res,'admin','');return {ok:true}
    }
    if(a==='ai'){
      let file
      if(b.mode==='pdf'){
        const source=await one(db,"SELECT data FROM triply.files WHERE id=$1 AND owner=$2 AND mime='application/pdf'",[b.file,b.id])
        if(!source)missing()
        file=Buffer.from(source.data)
      }
      return {file}
    }
    const out=await operate(db,b)
    if(a==='list'||a==='config')out.ai=!!provider(req)
    return out
  })
  if(a==='weather')result=await require('./_lib/triply-weather')(result.site,+b.day).catch(()=>({}))
  if(a==='ai'){await rate(req,'ai',30);result=await suggest(req,b,result.file)}
  if(a==='file'){
    res.setHeader('Content-Type',result.mime)
    if(result.mime==='application/pdf')res.setHeader('Content-Disposition','attachment; filename="booking.pdf"')
    return res.status(200).send(Buffer.from(result.data))
  }
  return res.status(200).json(result)
 }catch(err){
   if(!err.status)console.error('Triply operation failed',err.code||err.name)
   return res.status(err.status||500).json({error:err.status?err.message:'הפעולה נכשלה בשרת. נסו שוב בעוד רגע.'})
 }
}
