const {transaction}=require('./_lib/triply-db')
module.exports=async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store')
  res.setHeader('X-Robots-Tag','noindex, nofollow')
  if(req.method!=='GET')return res.status(405).end()
  try{
    await transaction(async db=>{await db.query('CREATE SCHEMA IF NOT EXISTS triply');await db.query('CREATE TABLE IF NOT EXISTS triply.migrations (version integer PRIMARY KEY)')})
    return res.status(200).json({service:'Triply',ready:true})
  }catch(e){
    const code=e.code==='42501'?'schema':e.message==='DB_CONFIG'?'configuration':e.message==='DB_IDENTITY'?'identity':e.code==='ECONNREFUSED'?'offline':e.code==='28P01'?'access':e.code==='DEPTH_ZERO_SELF_SIGNED_CERT'?'certificate':'connection'
    return res.status(503).json({service:'Triply',ready:false,stage:code})
  }
}
