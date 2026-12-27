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
  await page.locator('.opening').waitFor()
  const days=await page.locator('.journal').count()
  assert.equal(await page.locator('.day-intro').count(),days)
  const checkOpening=async i=>{
    const result=await page.locator('#day-'+i).evaluate(async (el)=>{
      const frame=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
      const title=el.querySelector('.day-headline')
      const img=el.querySelector('.day-frame img')
      scrollBy(0,el.getBoundingClientRect().top-.55*innerHeight)
      await frame()
      const initial=+getComputedStyle(title).opacity
      el.scrollIntoView({behavior:'instant'})
      await img.decode()
      await frame()
      const b=img.getBoundingClientRect(),h=title.getBoundingClientRect()
      return {initial,final:+getComputedStyle(title).opacity,full:b.left<=1&&b.right>=innerWidth-1&&b.top<=1&&b.bottom>=innerHeight-1,
        visible:h.top>80&&h.left>=-1&&h.right<=innerWidth+1&&h.bottom<innerHeight,
        active:document.querySelector('.trip-top').hasAttribute('data-over-photo')}
    })
    assert.ok(result.initial>0&&result.initial<1&&result.final===1&&result.full&&result.visible&&result.active,JSON.stringify(result))
  }
  for(let i=0;i<days;i++)await checkOpening(i)
  console.log(plan,'public chapters',days,'full photos and animated titles on mobile OK')
  const scrollRoute=async()=>{
    const route=await page.evaluate(async()=>{
      const stops=Array.from(document.querySelectorAll('.journal .visit'))
      const start=document.querySelector('.journal').getBoundingClientRect().top+scrollY-130
      const current=new Set()
      const activeDays=new Set()
      for(let y=start;y<document.body.scrollHeight;y+=103){
        scrollTo(0,y)
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
        const active=document.querySelector('.daystrip [aria-current=date]')
        if(active)activeDays.add(active.textContent)
        stops.forEach((node,i)=>{if(node.classList.contains('in-view'))current.add(i)})
        if(document.querySelectorAll('.journal')[document.querySelectorAll('.journal').length-1].getBoundingClientRect().bottom<0)break
      }
      return {stops:stops.length,activated:current.size,activeDays:activeDays.size}
    })
    console.log(plan,'live vertical route',JSON.stringify(route))
    assert.equal(route.stops,route.activated)
    assert.equal(route.activeDays,days)
  }
  await scrollRoute()
  if(await page.locator('.trip-mode').count()){
    await page.locator('.trip-mode').tap()
    await page.locator('.journey.quick').waitFor()
    assert.equal(await page.locator('.day-intro').count(),0)
    assert.equal(await page.locator('.journal').count(),days)
    await scrollRoute()
    await page.locator('.trip-mode').tap()
    await page.locator('.opening').waitFor()
  }
  if(plan==='Premium'){
    await page.locator('#atlas').evaluate(el=>el.scrollIntoView())
    const map=page.locator('.mapbox-trip[data-state=ready] .geo canvas')
    await map.waitFor({timeout:26000})
    await map.evaluate(el=>el.scrollIntoView({block:'center'}))
    const b=await map.boundingBox()
    const startY=await page.evaluate(()=>scrollY)
    const x=Math.round(b.x+b.width*.67)
    const start=Math.round(b.y+b.height*.70)
    for(const dy of [0,20,50,95,145,185,205]){
      await cdp.send('Input.dispatchTouchEvent',{type:dy?'touchMove':'touchStart',touchPoints:[{x,y:start-dy}]})
      await page.waitForTimeout(35)
    }
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
    await page.waitForFunction(y=>scrollY>y+80,startY)
    console.log('One finger scroll past the map verified')
    await page.waitForTimeout(600)
  }
  await page.setViewportSize({width:1440,height:900})
  await page.locator('.journey-nav [data-anchor=route]').click()
  const checkTarget=async sel=>{
    try {
      await page.waitForFunction(q=>{
       const el=document.querySelector(q)
       const delta=el.getBoundingClientRect().top-parseFloat(getComputedStyle(el).scrollMarginTop)
       return Math.abs(delta)<8
      },sel,{timeout:5000})
    }finally{
      console.log(sel,'position',await page.evaluate(q=>{
        const el=document.querySelector(q)
        return {top:el.getBoundingClientRect().top,intended:parseFloat(getComputedStyle(el).scrollMarginTop),y:scrollY}
      },sel))
    }
  }
  await checkTarget('#route')
  await page.locator('.daystrip button').last().click()
  await checkTarget('#day-'+(days-1))
  await page.locator('.daystrip button[aria-current=date]:last-child').waitFor()
  assert.equal(await page.locator('.daystrip button').last().getAttribute('aria-pressed'),'true')
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth),true)
  await page.waitForFunction(()=>Math.abs(document.querySelector('.journal:last-of-type').getBoundingClientRect().top)<1.5)
  await checkOpening(days-1)
  console.log(plan,'desktop chapter, photo and title verified')
  assert.deepEqual(errors,[])
  console.log(plan,'live journal, photo decode, swipe and day navigation OK')
  await page.close()
 }
 } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
