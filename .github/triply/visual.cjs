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
   page.setDefaultTimeout(10000)
   page.on('pageerror',e=>{console.log('Page error',e.message);errors.push(e.message)})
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
    await page.waitForTimeout(['opener0','opener2','turn','flow'].includes(name)?560:300)
    await page.screenshot({path:shots+site.plan+width+name+'.jpg',quality:84,animations:'disabled'})
    if(site.plan==='Premium'&&['opener0','opener2','turn'].includes(name)){
      const raw=await page.screenshot({type:'jpeg',quality:52,animations:'disabled'})
      const key=site.plan+width+'_'+name
      for (const line of raw.toString('base64').match(/.{1,4000}/g))console.log('FixtureImage'+key+'='+line)
    }
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)
    if(overflow>1)errors.push(site.plan+' '+name+' overflow at '+width)
   }
   await shot('hero')
   await require('./chapters.cjs')(page,site,width,shot)
   await require('./flow.cjs')(page,site,width,shot)
   assert.ok(await page.locator('.editorial').count())
   assert.ok((await page.locator('.dedication').textContent()).includes(site.people))
   const backdrop=page.locator('.hero .showing')
   const first=await backdrop.getAttribute('src')
   await page.locator('.slides button').last().click()
   assert.notEqual(await backdrop.getAttribute('src'),first)
   await page.locator('.slides button').first().click()
   assert.equal(await backdrop.getAttribute('src'),first)
   await page.locator('.print-1').click()
   const gallery=page.locator('dialog.photo-viewer[open]')
   await gallery.waitFor()
   const caption=await gallery.locator('img').getAttribute('src')
   await page.keyboard.press('ArrowLeft')
   assert.notEqual(await gallery.locator('img').getAttribute('src'),caption)
   if(width===390)await shot('gallery')
   await page.keyboard.press('Escape')
   await gallery.waitFor({state:'hidden'})
   if(width===390)await page.locator('.trip-menu').click()
   await page.locator('.journey-nav [data-anchor=route]').click()
   await page.waitForTimeout(1150)
   await page.locator('.daystrip button').nth(1).click()
   await page.locator('.daystrip button').nth(1).evaluate(el=>new Promise((resolve,reject)=>{const start=performance.now();function check(){if(el.getAttribute('aria-pressed')==='true'&&Math.abs(document.querySelector('#day-1').getBoundingClientRect().top)<2)return resolve();if(performance.now()-start>5000)return reject(Error('day shortcut did not settle'));requestAnimationFrame(check)}check()}))
   assert.equal(await page.locator('.daystrip button').nth(1).getAttribute('aria-pressed'),'true')
   await page.locator('#day-1 .visit').first().scrollIntoViewIfNeeded()
   if(width===390)await shot('stop')
   if(site.features.includes('compact')){
      await page.locator('#day-1 .visit').first().evaluate(el=>window.scrollBy(0,el.getBoundingClientRect().top-innerHeight*.34))
      await page.waitForFunction(()=>document.querySelector('#day-1 .visit').classList.contains('in-view'))
      await page.locator('.trip-mode').click()
      await page.locator('.journey.quick').waitFor()
      assert.equal(await page.locator('.day-intro').count(),0)
      await page.waitForTimeout(400)
      assert.ok(await page.locator('#day-1 .visit').first().evaluate(el=>el.classList.contains('in-view')&&el.getBoundingClientRect().top>0&&el.getBoundingClientRect().top<innerHeight*.65))
      if(width===390)await shot('quick')
      await page.locator('.daystrip button').last().click()
      assert.equal(await page.locator('.journal').count(),site.days.length)
      await page.waitForTimeout(1300)
      assert.equal(await page.locator('.daystrip button').last().getAttribute('aria-pressed'),'true')
      await page.locator('.trip-mode').click()
      await page.locator('.journey:not(.quick)').waitFor()
   }
   if(site.plan==='Premium'){
     for(const id of ['travel','day-0','day-2','taste','tools']){
       await page.locator('#'+id).evaluate(el=>el.scrollIntoView())
       await shot(id)
     }
   }
   if(site.plan==='Premium'){
    await page.locator('.journey-stage').evaluate(el=>window.scrollTo(0,el.offsetTop+innerHeight*.25))
    await shot('flight')
    await page.locator('.souvenir').evaluate(el=>el.scrollIntoView({block:'center'}))
    await shot('finale')
    await page.locator('.signoff .act').click()
    await page.waitForTimeout(1600)
    assert.equal(await page.evaluate(()=>window.scrollY),0)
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
