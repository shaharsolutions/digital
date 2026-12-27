'use strict'
const featureNames={
 flights:'טיסות, לינה ותחבורה',route:'מסלול לפי ימים',map:'מפה וניווט',countdown:'ספירה לאחור',packing:'רשימת ציוד',
 optimize:'סידור גאוגרפי',suggest:'המלצות',food:'גלריית טעימות',budget:'ניהול תקציב',weather:'תחזית וחלופות גשם',favorites:'מועדפים וביקורים',compact:'מצב טיול',
 call:'תיעוד שיחת אפיון',custom:'עיצוב אישי',cinema:'גלילה קולנועית',album:'ברכות ותמונות אישיות',alternatives:'מסלולים חלופיים',camera:'רעיונות לצילום',occasion:'אירועים מיוחדים'
}
const levels=Object.keys(featureNames)
const packages=[
 ['Basic',299,199,7,1,5],['Plus',599,399,14,2,12],['Premium',1190,799,21,3,19]
].map(([name,regular,launch,limit,rounds,n])=>({name,regular,launch,limit,rounds,features:levels.slice(0,n)}))
const stages=['ליד חדש','ממתין לפרטים','בהכנה','ממתין לאישור','בתיקונים','פורסם','הועבר לארכיון']
const currencies=['ILS','EUR','USD','GBP','THB','JPY','CAD','AUD','CHF','CZK','HUF','PLN','INR','AED','GEL','MAD','NZD','MXN','TRY','VND','KRW','BRL','ISK','NOK','DKK','SEK']
const clean=(v,n=1000)=>typeof v==='string'?v.trim().slice(0,n):''
const list=v=>Array.isArray(v)?v:[]
const txt=(o,fields,n=1000)=>Object.fromEntries(fields.split(' ').map(k=>[k,clean(o?.[k],n)]))
const dates=(start,end)=>{
 if(!isDate(start)||!isDate(end)||start>end)return []
 const size=1+(Date.parse(end)-Date.parse(start))/86400000
 return Array.from({length:Math.min(91,size)},(_,i)=>new Date(Date.parse(start)+i*86400000).toISOString().slice(0,10))
}
function isDate(x){return typeof x==='string'&&/^\d{4}-\d\d-\d\d$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x}
const day=(date)=>({date,items:[],alt:[]})
function redate(t,start,end){
 const target=dates(start,end)
 if(!target.length||target.length>90)return {...t,start,end}
 const all=[...list(t.days),...list(t.spare)]
 return {...t,start,end,days:target.map((date,i)=>({...day(date),...all[i],date})),spare:all.slice(target.length)}
}
function validLink(url){try{const u=new URL(url);return u.protocol==='https:'&&!u.username&&!u.password?u.href:''}catch{return ''}}
const localAsset=v=>typeof v==='string'&&/^asset:[a-f0-9]{40}$/.test(v)
const validImage=v=>localAsset(v)||/^photo:[a-z0-9]{2,22}$/.test(v)?v:validLink(v)
function coords(p){
 if(p?.lat==null||p?.lng==null||String(p.lat).trim()===''||String(p.lng).trim()==='')return false
 return Math.abs(+p.lat)<=90&&Math.abs(+p.lng)<=180
}
function place(p,f){
 const o=txt(p,'type title time endTime date endDate address cost duration tips description')
 if(!o.title)return null
 o.photo=validImage(p.photo);o.url=validLink(p.url);o.map=validLink(p.map)
 if(coords(p)){o.lat=+p.lat;o.lng=+p.lng}
 if(f.includes('suggest'))o.recommended=!!p.recommended
 return o
}
function project(t){
 const f=t.terms.features,yes=k=>f.includes(k),places=arr=>list(arr).filter(p=>p&&(!p.recommended||yes('suggest'))).map(p=>place(p,f)).filter(Boolean)
 const out={...txt(t,'title destination cities start end people'),cover:validImage(t.cover),features:f,plan:t.terms.name}
 if(yes('custom'))Object.assign(out,txt(t,'color theme subtitle'))
 if(yes('album'))Object.assign(out,{greeting:clean(t.greeting,3000),album:list(t.album).map(validImage).filter(Boolean)})
 if(yes('occasion'))out.event=clean(t.event)
 if(yes('budget'))Object.assign(out,{currency:t.currency,budget:Number(t.budget)||0})
 if(yes('flights'))out.transit=places(t.transit)
 if(yes('packing'))out.packing=clean(t.packing,2500)
 if(yes('route'))out.days=list(t.days).slice(0,t.terms.limit).map(d=>{
   const x={...txt(d,'date title city intro'),photo:validImage(d.photo),items:places(d.items)}
   if(yes('alternatives'))x.alt=places(d.alt)
   if(yes('camera'))x.shots=clean(d.shots)
   if(yes('weather'))x.rain=clean(d.rain)
   return x
 })
 return out
}
function media(out){
 const refs=new Set()
 function walk(v){if(!v||typeof v!=='object')return
   for(const p of [v.cover,v.photo,...list(v.album)])if(localAsset(p))refs.add(p.slice(6))
   for(const k of ['transit','days','items','alt'])for(const item of list(v[k]))walk(item)
 }
 walk(out);return [...refs]
}
function check(t){
 const datesInTrip=dates(t.start,t.end)
 if(!clean(t.destination))return 'יש להזין יעד'
 if(!datesInTrip.length)return 'יש לבחור תאריכי יציאה וחזרה תקינים'
 if(datesInTrip.length>t.terms.limit)return 'החבילה מאפשרת עד '+t.terms.limit+' ימים. קצרו את הטיול או שדרגו חבילה.'
 if(datesInTrip.length!==list(t.days).length||datesInTrip.some((date,i)=>date!==t.days[i]?.date))return 'יש לעדכן את ימי המסלול'
 if(!Number.isInteger(+t.travelers)||+t.travelers<1)return 'יש להזין מספר מטיילים'
 if(t.terms.features.includes('route')&&!t.days.some(d=>d.title||d.intro||d.items?.some(p=>clean(p.title))))return 'הוסיפו לפחות פעילות אחת או תיאור ליום במסלול'
 if(t.aiPending)return 'יש לאשר או לדחות את הצעת הבינה המלאכותית'
 return ''
}
function optimize(items){
 const known=items.filter(coords)
 if(known.length<3)return items
 const path=[known.shift()]
 const rad=Math.PI/180
 while(known.length){
   const p=path.at(-1)
   const len=o=>Math.sin((o.lat-p.lat)*rad/2)**2+Math.cos(p.lat*rad)*Math.cos(o.lat*rad)*Math.sin((o.lng-p.lng)*rad/2)**2
   known.sort((a,b)=>len(a)-len(b));path.push(known.shift())
 }
 return items.map(i=>coords(i)?path.shift():i)
}
const dateIL=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jerusalem'}).format(new Date())
module.exports={featureNames,packages,stages,currencies,clean,list,dates,redate,validLink,validImage,localAsset,coords,project,media,check,optimize,isDate,dateIL}
