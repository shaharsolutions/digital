// Browser-level check of the built client and the real API against an ephemeral database.
// No live account, production DB, AI provider, or WhatsApp requests.
const assert = require('node:assert/strict')
const fs = require('node:fs'), path=require('node:path'), crypto=require('node:crypto')
const {chromium}=require('playwright-core')
const {PGlite}=require('@electric-sql/pglite')
const root=process.cwd()
const apiPath=p=>path.join(root,'api/_lib/triply-'+p+'.js')
async function run(){
 const db = new PGlite()
 const dbModule=require.resolve(apiPath('db'))
 require.cache[dbModule]={id:dbModule,loaded:true,exports:{transaction:f=>db.transaction(f)}}
 const seed=require(apiPath('seed'))
 const code=crypto.randomBytes(32).toString('hex')
 seed.digest=crypto.createHash('sha256').update(code).digest('hex')
 const api=require(path.join(root,'api/triply.js'))
 const browser=await chromium.launch({channel:'chrome',headless:true})
 const origin='https://shaharsolutions.com'
 const config=require(path.join(root,'vercel.json'))
 const policy=config.headers.find(item=>item.source==='/triply/admin').headers
 const headers=Object.fromEntries(policy.map(({key,value})=>[key,value]))
 const types={'.js':'application/javascript','.css':'text/css','.html':'text/html','.woff2':'font/woff2','.webp':'image/webp','.svg':'image/svg+xml'}
 const errors=[]
 const emulate=async route=>{
   const request=route.request(),url=new URL(request.url())
   if(url.origin!==origin)return route.abort()
   let file=url.pathname
   if(file==='/api/triply'){
      const req={method:request.method(),headers:await request.allHeaders(),body:request.postDataJSON()||{},query:Object.fromEntries(url.searchParams)}
      const reply={status:200,headers:{}}
      const res={setHeader:(k,v)=>{reply.headers[k]=v},status:s=>{reply.status=s;return res},json:v=>{reply.json=v},send:buf=>{reply.body=buf}}
      await api(req,res)
      if(reply.status>=500)errors.push('server error '+req.body.a)
      return route.fulfill(reply)
   }
   if(file==='/triply/admin')file+='/index.html'
   if(file.startsWith('/triply/trip/'))file='/triply/trip/index.html'
   const local=path.resolve(root,'.'+file)
   if(!local.startsWith(root+'/triply/')||!fs.existsSync(local)||!fs.statSync(local).isFile())return route.fulfill({status:404})
   return route.fulfill({path:local,contentType:types[path.extname(file)],headers:file.endsWith('html')?headers:{}})
 }
 const tab=async width=>{
   const context=await browser.newContext({viewport:{width,height:900},hasTouch:width<600,serviceWorkers:'block'})
   await context.route('**/*',emulate)
   const page=await context.newPage()
   page.on('pageerror',err=>{errors.push(err.name+': '+err.message.slice(0,130))})
   page.setDefaultTimeout(8000)
   return page
 }
 const admin=await tab(1440),guest=await tab(390)
 const click=label=>admin.getByRole('button',{name:label,exact:true}).click()
 const field=label=>admin.getByLabel(label,{exact:true}).and(admin.locator("input,textarea,select"))
 const set=(label,value)=>field(label).fill(value)
 const step=i=>admin.locator('.stepbar button').nth(i-1).click()
 const fits=async page=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+2))
 let stage=''
 const check=s=>{stage=s;console.log(s)}
 try{
   check('Activate ephemeral owner')
   await admin.goto(origin+'/triply/admin')
   await admin.locator('input[type=file]').setInputFiles({name:'Triply-Setup.txt',mimeType:'text/plain',buffer:Buffer.from(code)})
   await admin.waitForFunction(()=>document.querySelector('[name=code]')?.value.length>0)
   const pwd=crypto.randomBytes(24).toString('hex')
   for(const name of ['password','again'])await admin.locator('input[name='+name+']').fill(pwd)
   await admin.locator('.signin form .act').click()
   await admin.locator('.welcome').waitFor()
   await fits(admin)
   check('Enter a Basic booking and split payments')
   await click('יצירת טיול חדש')
   await set('שם מלא','נוסע בדיקה')
   await set('טלפון','0000000000')
   await admin.locator('.plan-picker button').filter({hasText:'Basic'}).click()
   await click('+ הוספת תשלום')
   await set('סכום שהתקבל ₪','49')
   await set('תאריך קבלת התשלום','2025-11-11')
   await click('התקבלה כל היתרה')
   assert.equal(await field('סכום שהתקבל ₪').count(),2)
   assert.equal(+(await field('סכום שהתקבל ₪').last().inputValue()),150)
   check('Enter dates and flights')
   await step(2)
   await set('יעד ראשי','ליסבון')
   await set('תאריך יציאה','2028-04-01')
   await set('תאריך חזרה','2028-04-03')
   await step(3)
   await click('טיסה')
   await set('שם או מסלול','טיסת בדיקה')
   await admin.locator('dialog form button[type=submit]').click()
   check('Paste itinerary and inspect preview')
   await step(4)
   await click('עוזר התכנון')
   await admin.locator('dialog textarea').fill('יום 1 - מגיעים\nשוק\nיום 2 - טיול\nסיור\nיום 3 - חוזרים\nקפה')
   await click('הכנת הצעה לבדיקה')
   await click('אישור והוספה לטיוטה')
   await step(5)
   await set('כותרת האתר','מסע בדיקה')
   await step(6)
   const preview=admin.frameLocator('iframe').locator('h1')
   await preview.filter({hasText:'מסע בדיקה'}).first().waitFor()
   await fits(admin)
   await click('מחשב')
   await click('טלפון')
   check('Publish and verify QR / WhatsApp URL')
   await click('פרסום האתר')
   const href=await field('כתובת הטיול').inputValue()
   assert.ok(href.startsWith(origin+'/triply/trip/')&&href.split('/').at(-1).length===32)
   assert.ok((await admin.locator('dialog .qr').getAttribute('href')).startsWith('data:image/svg+xml'))
   const wa=new URL(await admin.locator('a[href^="https://wa.me/"]').getAttribute('href'))
   assert.ok(wa.searchParams.get('text').includes(href))
   await guest.goto(href)
   const title=async expected=>{
     await guest.locator('h1').filter({hasText:expected}).waitFor()
     await fits(guest)
   }
   await title('מסע בדיקה')
   assert.equal(await guest.getByText('טיסת בדיקה').first().count(),1)
   assert.equal(await guest.getByText('נוסע בדיקה').count(),0)
   const data=(await db.query("select doc from triply.trips where doc->>'title'='מסע בדיקה'")).rows[0].doc
   assert.equal(data.paid,199)
   assert.equal(data.receipts[0].paidOn,'2025-11-11')
   assert.equal(data.days.length,3)
   check('Edit a published journey on a narrow screen')
   await click('סגירה')
   await admin.setViewportSize({width:390,height:844})
   await step(5)
   await fits(admin)
   await set('כותרת האתר','עדכון בדיקה')
   await click('שמירת טיוטה')
   await admin.getByText('הטיוטה נשמרה',{exact:true}).waitFor()
   await guest.reload()
   await title('מסע בדיקה')
   await step(6)
   await click('פרסום עדכונים')
   assert.equal(await field('כתובת הטיול').inputValue(),href)
   await guest.reload()
   await title('עדכון בדיקה')
   check('Pause, check denial and restore')
   await click('השהיית גישה')
   await admin.getByRole('button',{name:'הפעלה מחדש'}).waitFor()
   await guest.reload()
   await title('הקישור אינו פעיל כרגע')
   await click('הפעלה מחדש')
   await admin.getByRole('button',{name:'השהיית גישה'}).waitFor()
   await guest.reload()
   await title('עדכון בדיקה')
   await click('סגירה')
   await click('חזרה ללקוחות')
   await admin.getByText(/נוסע בדיקה/).filter({visible:true}).first().waitFor()
   await fits(admin)
   assert.deepEqual(errors,[])
   console.log('Triply isolated E2E passed')
 }catch(e){
   console.error(stage, e.name, String(e.message).split('\n').slice(0,5).join('\n').replace(/[a-f0-9]{40,}/ig,'[omitted]'))
   console.error(errors,await admin.locator('[role=alert]').allTextContents())
   process.exitCode=1
 }finally{await browser.close();await db.close()}
}
run().catch(err=>{console.error(err.name);process.exitCode=1})
