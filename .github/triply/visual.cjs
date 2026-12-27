const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const {chromium}=require('playwright-core')
const {project}=require('../../api/_lib/triply-model')
const {trips}=require('../../api/_lib/triply-seed')
const base='https://preview.test'
const dir=path.resolve('triply')
const shots='previews/'
fs.mkdirSync(shots,{recursive:true})
async function run(){
 const browser=await chromium.launch({channel:'chrome'})
 const errors=[]
 try {
 for(const sample of trips.filter(t=>t.sample)){
  const site=project(sample)
  await Promise.all([390,1440].map(async width=>{
   const page=await browser.newPage({viewport:{width,height:width===390?844:920},hasTouch:width===390,deviceScaleFactor:1})
   page.setDefaultTimeout(5500)
   page.on('pageerror',e=>errors.push(e.message))
   await page.route('**/*',r=>{
    const u=new URL(r.request().url())
    if(u.origin!==base)return r.abort()
    const pathname=u.pathname
    if(pathname==='/api/triply')return r.fulfill({json:{site}})
    const file=path.join(dir,pathname.startsWith('/zaznu/trip/')?'trip/index.html':pathname.replace(/^\/zaznu\//,''))
    return file.startsWith(dir+'/')&&fs.existsSync(file)?r.fulfill({path:file}):r.abort()
   })
   await page.goto(base+'/zaznu/trip/fixture')
   await page.locator('.journey h1').waitFor()
   await page.evaluate(()=>document.fonts.ready)
   const shot=async name=>{
    await page.waitForTimeout(850)
    await page.screenshot({path:shots+site.plan+width+name+'.jpg',quality:84,animations:'disabled'})
    if(site.plan==='Premium'&&['hero','day-0','travel'].includes(name)){
      const raw=await page.screenshot({type:'jpeg',quality:52,animations:'disabled'})
      const key=width+'_'+name
      for (const line of raw.toString('base64').match(/.{1,4000}/g))console.log('FixtureImage'+key+'='+line)
    }
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)
    if(overflow>1)errors.push(site.plan+' '+name+' overflow at '+width)
   }
   await shot('hero')
   if(site.plan==='Premium'){
     for(const id of ['travel','day-0','tools']){
       await page.locator('#'+id).evaluate(el=>el.scrollIntoView())
       await shot(id)
     }
   }
   console.log(site.plan,width,'rendered')
   await page.close()
  }))
 }
 assert.equal(trips.filter(t=>t.sample).length,3)
 assert.deepEqual(errors,[])
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
