const {coords,dates}=require('./triply-model')
const cache=new Map()
module.exports=async(site,i)=>{
 const d=site.days?.[i]
 if(!d||!site.features.includes('weather'))return {}
 const p=d.items.find(coords)||site.days.flatMap(x=>x.items).find(coords)
 if(!p)return {}
 const key='lat='+(+p.lat).toFixed(2)+'&lon='+(+p.lng).toFixed(2)
 let hit=cache.get(key)
 if(!hit||hit.until<Date.now()){
  const res=await fetch('https://api.met.no/weatherapi/locationforecast/2.0/compact?'+key,{headers:{'User-Agent':'Triply/1.0 https://shaharsolutions.com/triply'},signal:AbortSignal.timeout(4500)})
  if(!res.ok)return {}
  const data=await res.json()
  hit={until:Math.max(Date.now()+3600000,Date.parse(res.headers.get('expires'))||0),times:data.properties.timeseries}
  if(cache.size>120)cache.clear()
  cache.set(key,hit)
 }
 const rows=hit.times.filter(x=>x.time.startsWith(d.date))
 if(!rows.length)return {}
 const temps=rows.map(x=>x.data.instant.details.air_temperature)
 return {low:Math.round(Math.min(...temps)),high:Math.round(Math.max(...temps)),rain:rows.some(x=>(x.data.next_6_hours||x.data.next_1_hours)?.details.precipitation_amount>0)}
}
