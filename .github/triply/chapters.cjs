const assert=require('node:assert/strict')
module.exports=async function chapters(page,site,width,shot){
 const total=site.days.length
 const inspect=async(i,phase=0)=>{
  const data=await page.locator('#day-'+i).evaluate(async(day,phase)=>{
   const frame=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
   scrollBy(0,day.getBoundingClientRect().top+phase*innerHeight)
   await frame()
   const query=q=>day.querySelector(q)
   const img=query('.day-frame img')
   await img.decode()
   await frame()
   const rect=img.getBoundingClientRect(),stage=query('.day-stage').getBoundingClientRect()
   const title=query('.day-headline').getBoundingClientRect()
   return {active:Array.from(document.querySelectorAll('.daystrip button')).findIndex(x=>x.getAttribute('aria-pressed')==='true'),
    image:rect.left<=1&&rect.right>=innerWidth-1&&rect.top<=1&&rect.bottom>=innerHeight-1,
    full:Math.abs(stage.width-innerWidth)<=1&&Math.abs(stage.height-innerHeight)<=1,
    heading:title.top>100&&title.bottom<=innerHeight-4&&title.left>=0&&title.right<=innerWidth,
    opacity:+getComputedStyle(query('.day-headline')).opacity,over:document.querySelector('.trip-top').hasAttribute('data-over-photo'),
    offset:Math.round(day.getBoundingClientRect().top),width:query('.chapter-photo').offsetWidth,height:innerHeight}
  },phase)
  return data
 }
 assert.equal(await page.locator('.day-intro').count(),total)
 const snapshots=[]
 for(let i=0;i<total;i++){
  const view=await inspect(i)
  if(site.plan==='Premium'&&[0,2].includes(i))await shot('opener'+i)
  snapshots.push(view)
 }
 console.log('Day openings',site.plan,width,JSON.stringify(snapshots))
 if(site.plan==='Premium'){
   const fading=await inspect(2,.31)
   await shot('turn')
   const incoming=await inspect(2,-.55)
   console.log('Scrub',width,JSON.stringify({fading,incoming}))
   assert.ok(incoming.opacity>0&&incoming.opacity<1)
   assert.equal((await inspect(2)).opacity,1)
   await page.emulateMedia({reducedMotion:'reduce'})
   const still=await inspect(2,-.55)
   assert.equal(still.opacity,1)
   await page.emulateMedia({reducedMotion:'no-preference'})
   if(width===390){
     for(const [w,h] of [[320,568],[844,390],[768,1024],[1024,768],[390,844]]){
       await page.setViewportSize({width:w,height:h})
       await page.waitForTimeout(190)
       const view=await inspect(2)
       const img=await page.locator('#day-0 .day-frame img').first().getAttribute('src')
       const layout=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)
       console.log('Rotation',w,h,img,layout,JSON.stringify(view))
       assert.ok(layout<=1&&view.opacity===1&&view.image)
       assert.ok(img.endsWith(w>h?'/tram.webp':'/mobile.webp'))
     }
   }
 }
 for(const [index,v] of snapshots.entries()){
   assert.equal(v.active,index)
   assert.ok(v.full&&v.image&&v.heading&&v.over&&v.opacity===1,JSON.stringify(v))
 }
 await page.evaluate(()=>window.scrollTo(0,0))
 await page.waitForFunction(()=>window.scrollY===0&&document.querySelector('.slides [aria-pressed=true]')?.getAttribute('aria-label')==='תמונת פתיחה 1')
}
