'use strict'
const {Pool,Client}=require('pg')
const {isIP}=require('node:net')
// The legacy database uses a private certificate on an IP. In that mode,
// authenticate both peers with pg's channel-bound SCRAM over TLS or fail closed.
class BoundClient extends Client {
  fail(){this.connection.stream.destroy(new Error('Database server authentication required'))}
  _handleAuthCleartextPassword(){this.fail()}
  _handleAuthMD5Password(){this.fail()}
  _handleAuthSASL(msg){
    if(!msg.mechanisms.includes('SCRAM-SHA-256-PLUS')||!this.connection.stream.encrypted)return this.fail()
    super._handleAuthSASL(msg)
  }
  async _handleAuthSASLFinal(msg){
    if(this.saslSession?.mechanism!=='SCRAM-SHA-256-PLUS')return this.fail()
    await super._handleAuthSASLFinal(msg)
    if(this.saslSession===null)this.bound=true
  }
}
let pool
async function connect(){
  if(!pool){
    const cs=process.env.TRIPLY_DATABASE_URL||process.env.POSTGRES_URL||process.env.DATABASE_URL
    if(!cs)throw Error('DB_CONFIG')
    const u=new URL(cs)
    const ca=process.env.TRIPLY_DB_CA?.replace(/\\n/g,'\n')
    const legacy=!ca&&!process.env.TRIPLY_DATABASE_URL&&isIP(u.hostname)
    for(const k of [...u.searchParams.keys()])if(k.startsWith('ssl'))u.searchParams.delete(k)
    const ssl={minVersion:'TLSv1.2',rejectUnauthorized:!legacy,...(ca?{ca}:{})}
    pool=new Pool({connectionString:u.href,ssl,Client:legacy?BoundClient:Client,enableChannelBinding:true,max:2,application_name:'triply',idleTimeoutMillis:8000,connectionTimeoutMillis:6000,statement_timeout:12000})
    pool.on('error',()=>console.warn('Triply database connection closed'))
  }
  const c=await pool.connect()
  if(c instanceof BoundClient&&!c.bound){c.release(true);throw Error('DB_IDENTITY')}
  return c
}
async function transaction(fn){
  const c=await connect()
  try{await c.query('BEGIN');const r=await fn(c);await c.query('COMMIT');return r}
  catch(err){await c.query('ROLLBACK').catch(()=>{});throw err}
  finally{c.release()}
}
module.exports={transaction}
