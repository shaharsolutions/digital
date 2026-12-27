const assert=require('node:assert/strict')
const {chromium}=require('playwright-core')
const demos=[['Basic','1gYqtOXjWI0A0rsc1ruMYiV_D6-dzzoX'],['Plus','VVkQjUKPuapbX6tZPcdCMrM41GwpCMMv'],['Premium','JqtEu7iUX2WzOw-j2ywL998LVf-lDPZ5']]
;(async()=>{
 const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']})
 try {
 for (const [plan,token] of demos){
  const page=await browser.newPage({viewport:{width:375,height:812},hasTouch:true})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.name))
  page.setDefaultTimeout(14000)
  const response=await page.goto('https://shaharsolutions.com/zaznu/trip/'+token,{waitUntil:'domcontentloaded'})
  assert.equal(response.status(),200)
  await page.locator('.editorial .splash .print-1').waitFor()
  await page.evaluate(()=>document.fonts.ready)
  assert.equal(await page.locator('.editorial .splash').evaluate(el=>getComputedStyle(el).display!=='none'&&el.getBoundingClientRect().height>700&&document.documentElement.scrollWidth===innerWidth),true)
  await page.locator('.editorial .splash img.backdrop').first().evaluate(img=>img.decode())
  await page.locator('.print-1').tap()
  const img=page.locator('dialog[open] img')
  await img.waitFor()
  const original=await img.getAttribute('src')
  const cdp=await page.context().newCDPSession(page)
  for(const [type,x] of [['touchStart',90],['touchMove',195],['touchMove',283],['touchEnd',0]]){
    await cdp.send('Input.dispatchTouchEvent',{type,touchPoints:x?[{x,y:350}]:[]})
  }
  await page.waitForFunction(original=>document.querySelector('dialog[open] img')?.getAttribute('src')!==original,original)
  await img.evaluate(img=>img.decode())
  await page.locator('.photo-close').tap()
  await page.setViewportSize({width:1440,height:900})
  await page.locator('.journey-nav [data-anchor=route]').click()
  await page.waitForTimeout(1100)
  await page.locator('.daystrip button').last().click()
  await page.waitForTimeout(1200)
  assert.equal(await page.locator('.daystrip button').last().getAttribute('aria-pressed'),'true')
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth),true)
  assert.deepEqual(errors,[])
  console.log(plan,'live journal, photo decode, swipe and day navigation OK')
  await page.close()
 }
 } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
