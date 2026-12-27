const one=selector=>document.querySelector(selector)
const menu=one('.hamburger'),nav=one('#nav')
function toggleMenu(on) {
  menu.setAttribute('aria-expanded',String(on))
  nav.classList.toggle('open',on)
}
menu.addEventListener('click',()=>toggleMenu(menu.getAttribute('aria-expanded')!=='true'))
document.addEventListener('click',e=>{if(!menu.contains(e.target))toggleMenu(false)})
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&nav.classList.contains('open')){toggleMenu(false);menu.focus()}
})
document.addEventListener('focusin',e=>{
  if(!nav.contains(e.target)&&!menu.contains(e.target))toggleMenu(false)
})
const picker=one('.date-picker'),days=[...picker.querySelectorAll('button')]
const plans=[...document.querySelectorAll('.plan')],photo=one('.phone-hero')
const overlay='linear-gradient(180deg,#14243750 0%,transparent 32%,#0c182cc9 100%),'
const showDay=n=>{
  days.forEach((day,i)=>{
    day.setAttribute('aria-pressed',String(i===n))
    plans[i].hidden=i!==n
  })
  photo.style.backgroundImage=overlay+'url("/triply/demo/photos/'+plans[n].dataset.photo+'.webp")'
}
days.forEach((button,i)=>{
  button.addEventListener('click',()=>showDay(i))
  button.addEventListener('keydown',e=>{
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
      e.preventDefault()
      const n=(i+(e.key==='ArrowLeft'?1:-1)+days.length)%days.length
      showDay(n)
      days[n].focus()
    }
  })
})
let start=null
one('.screen').addEventListener('touchstart',e=>{
  start=[e.touches[0].clientX,e.touches[0].clientY]
},{passive:true})
one('.screen').addEventListener('touchend',e=>{
  if(!start)return
  const dx=e.changedTouches[0].clientX-start[0],dy=e.changedTouches[0].clientY-start[1]
  start=null
  if(Math.abs(dx)<42||Math.abs(dx)<Math.abs(dy)*1.45)return
  const n=plans.findIndex(el=>!el.hidden)
  showDay((n+(dx>0?1:-1)+days.length)%days.length)
},{passive:true})
const dialog=one('dialog')
one('#attribution').addEventListener('click',()=>dialog.showModal())
dialog.addEventListener('click',e=>{
  if(e.target===dialog&&e.clientX!==0&&!dialog.matches(':hover'))dialog.close()
})
const form=one('.contact form')
const selectedPackage=form.elements.namedItem('package')
document.querySelectorAll('[data-package]').forEach(link=>{
  link.addEventListener('click',()=>{
    selectedPackage.value=link.dataset.package
  })
})
form.addEventListener('submit',e=>{
  e.preventDefault()
  const destination=form.elements.destination.value.trim()
  const duration=form.elements.duration.value
  const durationText=duration==='עוד לא החלטנו'?'עוד לא החלטנו לכמה זמן.':'משך הטיול המתוכנן הוא '+duration+'.'
  const inquiry=selectedPackage.value
    ? 'היי, ראיתי את חבילת Triply '+selectedPackage.value+' ואשמח לשמוע עליה ועל מחיר ההשקה.'
    : 'היי, ראיתי את Triply ואשמח לעזרה בבחירת חבילה לטיול שלנו.'
  const message=inquiry+'\nהיעד שלנו הוא '+destination+'.\n'+durationText
  window.open(form.action+'?text='+encodeURIComponent(message),'_blank','noopener,noreferrer')
})
if('IntersectionObserver' in window&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
  const observer=new IntersectionObserver(entries=>entries.forEach(entry=>{
    if(entry.isIntersecting){entry.target.classList.add('arrive');observer.unobserve(entry.target)}
  }),{threshold:.08})
  document.querySelectorAll('.reveal').forEach(section=>observer.observe(section))
}
