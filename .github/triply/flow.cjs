const assert=require('node:assert/strict')
async function checkFlow(page,site,width,shot){
 const proof=await page.evaluate(async()=>{
   const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
   const root=document.scrollingElement
   const ids=q=>Array.from(document.querySelectorAll(q))
   const stops=ids('.journal .visit'),pictures=ids('.bites article,.album figure'),days=ids('.journal')
   const visited=new Set(),photos=new Set(),chapters=new Set(),covers=new Set()
   const capture=()=>{
     const current=document.querySelector('.daystrip [aria-current=date]')
     chapters.add(ids('.daystrip button').indexOf(current))
     stops.forEach((el,i)=>{if(el.classList.contains('in-view'))visited.add(i)})
     pictures.forEach((el,i)=>{
       const box=el.getBoundingClientRect()
       if(box.left>=-1&&box.right<=innerWidth+1&&box.top<innerHeight*.7&&box.bottom>innerHeight*.28)photos.add(i)
     })
     const hero=document.querySelector('.hero .showing')
     if(hero&&hero.getBoundingClientRect().bottom>innerHeight*.5)covers.add(hero.src)
   }
   const top=document.querySelector('.hero')?.getBoundingClientRect().top
   let steps=0
   while(steps++<300){
     await frame()
     capture()
     if(scrollY+innerHeight>=root.scrollHeight-1)break
     window.scrollBy(0,ids('.reel[data-moving]').some(el=>{const rect=el.getBoundingClientRect();return rect.top<innerHeight&&rect.bottom>0})?42:124)
   }
   const reached=document.querySelector('.souvenir').getBoundingClientRect().top<innerHeight
   const info={top,steps,cover: covers.size,current:visited.size,stops:stops.length,day:chapters.size,total:days.length,seen:photos.size,photos:pictures.length,reached,overflow:root.scrollWidth-innerWidth}
   window.scrollTo(0,0)
   await frame()
   info.back=ids('.daystrip button').findIndex(el=>el.getAttribute('aria-current')==='date')
   return info
 })
 console.log('Vertical-only proof',site.plan,width,JSON.stringify(proof))
 assert.equal(proof.day,proof.total)
 assert.equal(proof.current,proof.stops)
 assert.equal(proof.seen,proof.photos)
 assert.equal(proof.reached,true)
 assert.equal(proof.back,0)
 assert.equal(proof.overflow,0)
 if(site.plan==='Premium'){
  assert.equal(proof.cover,4)
  await page.locator('#day-0 .visit').nth(1).evaluate(el=>window.scrollBy(0,el.getBoundingClientRect().top-innerHeight*.36))
  await shot('flow')
  if(width===1440)assert.ok(await page.locator('#day-0 .stop-frame').isVisible())
  else{
    await page.locator('#album .reel').evaluate(el=>window.scrollBy(0,el.getBoundingClientRect().top+el.offsetHeight/2-innerHeight/2))
    await shot('album-progress')
    await page.emulateMedia({reducedMotion:'reduce'})
    await page.waitForFunction(()=>!document.querySelector('.reel[data-moving]'))
    assert.ok(await page.locator('.reel .album figure').evaluateAll(els=>els.every(e=>e.getBoundingClientRect().right<=innerWidth+1)))
    await page.emulateMedia({reducedMotion:'no-preference'})
  }
  await page.evaluate(()=>window.scrollTo(0,0))
  await page.waitForFunction(()=>window.scrollY===0&&document.querySelector('.slides [aria-pressed=true]')?.getAttribute('aria-label')==='תמונת פתיחה 1')
 }
}
module.exports=checkFlow
