// Shared presentation for published journeys and the editor's preview iframe.
// Only the already projected trip, its actions and its resolved image URLs are used.
globalThis.ZaznuJournal = function Journal({React:R,site,book,quick,resolvePhoto,host,go,children,className,style}) {
  const h=R.createElement
  const [splash,navigation,...chapters]=children
  const [,top,text]=splash.props.children
  const [logo,mode]=top.props.children
  const [,title,,subtitle,countdown]=text.props.children
  const links=R.Children.toArray(navigation.props.children)
  const [menu,setMenu]=R.useState(false)
  const [fixed,pin]=R.useState(false)
  const [active,setActive]=R.useState(null)
  const [failed,hide]=R.useState([])
  const header=R.useRef(),meter=R.useRef(),modal=R.useRef(),touch=R.useRef(),toggle=R.useRef()
  const frames=[]
  const add=(ref,label,chapter)=>{
    if(!ref||frames.some(f=>f.ref===ref))return
    const src=resolvePhoto(ref)
    if(src&&!failed.includes(src))frames.push({src,label,ref,chapter})
  }
  add(site.cover,site.destination||site.title,'cover')
  book.forEach((d,i)=>add(d.photo,d.city||d.title||site.destination,'day-'+i))
  book.forEach((d,i)=>d.items.forEach(p=>add(p.photo,p.title,'day-'+i)))
  site.album?.forEach(ref=>add(ref,site.people||site.destination,'album'))
  site.transit?.forEach(p=>add(p.photo,p.title,'travel'))
  const [main,...others]=frames
  const back=others.find(f=>f.chapter==='day-2'&&f!==others[0])||others[1]
  const current=frames.find(f=>f.src===active),index=frames.indexOf(current)
  const step=n=>setActive(frames[(index+n+frames.length)%frames.length]?.src)
  const close=()=>setActive(null)
  R.useEffect(()=>{
    if(!current||!modal.current)return
    const node=modal.current,doc=node.ownerDocument,prev=doc.body.style.overflow
    doc.body.style.overflow='hidden'
    node.showModal()
    return()=>{node.close();doc.body.style.overflow=prev}
  },[!!current])
  R.useEffect(()=>{
    const el=host.current,w=el?.ownerDocument.defaultView
    if(!w?.requestAnimationFrame)return
    const days=[...el.querySelectorAll('.journal')]
    const tabs=[...el.querySelectorAll('.daystrip button')]
    const areas=[...el.querySelectorAll('.trip-wrap[id]')]
    const buttons=[...el.querySelectorAll('.journey-nav button')]
    let task=0,last=-1
    const draw=()=>{
      task=0
      const pos=w.scrollY, end=Math.max(el.offsetHeight-w.innerHeight,1)
      pin(pos>48)
      if(meter.current)meter.current.style.transform='scaleX('+Math.min(1,pos/end)+')'
      let id=areas.filter(s=>s.getBoundingClientRect().top<w.innerHeight*.4).at(-1)?.id
      if(pos>=end-2&&pos>0)id=areas.at(-1)?.id
      buttons.forEach(b=>b.classList.toggle('here',b.dataset.anchor===id))
      if(quick)return
      const day=Math.max(0,days.filter(d=>d.getBoundingClientRect().top<Math.max(210,w.innerHeight*.43)).length-1)
      if(day!==last){
        tabs.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===day)))
        const b=tabs[day],strip=b?.parentElement
        if(strip){
          const r=strip.getBoundingClientRect(),t=b.getBoundingClientRect()
          if(t.left<r.left||t.right>r.right)strip.scrollBy({left:t.left-r.left+(t.width-r.width)/2,behavior:'instant'})
        }
        last=day
      }
    }
    const queue=()=>{if(!task)task=w.requestAnimationFrame(draw)}
    const observer=w.ResizeObserver&&new w.ResizeObserver(queue)
    observer?.observe(el)
    w.addEventListener('scroll',queue,{passive:true})
    w.addEventListener('resize',queue)
    queue()
    return()=>{w.cancelAnimationFrame(task);observer?.disconnect();w.removeEventListener('scroll',queue);w.removeEventListener('resize',queue)}
  },[quick,site,book.length,links.length])
  R.useEffect(()=>{
    if(!menu)return
    const doc=host.current.ownerDocument
    const esc=e=>{if(e.key==='Escape'){setMenu(false);toggle.current?.focus()}}
    const out=e=>{if(!header.current?.contains(e.target))setMenu(false)}
    doc.addEventListener('keydown',esc)
    doc.addEventListener('pointerdown',out)
    return()=>{doc.removeEventListener('keydown',esc);doc.removeEventListener('pointerdown',out)}
  },[menu])
  const art=(path,box='0 0 24 24',opts={})=>h('svg',{viewBox:box,fill:'none',stroke:'currentColor',strokeWidth:1.8,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true,...opts},h('path',{d:path}))
  const heart=art('M27 43S-1 27 4 11C8-1 24 4 25 18 32-1 47-2 49 12 52 26 31 37 24 45M5 14C6 23 17 35 28 41','0 0 54 48',{className:'heart-line',strokeWidth:3})
  const cross=art('M5 5L19 19M19 5L5 19')
  const closeButton=h('button',{className:'photo-close',onClick:close,'aria-label':'סגירת האלבום'},cross)
  const gallery=current&&h('dialog',{ref:modal,className:'photo-viewer','aria-label':'אלבום המסע',onCancel:close,
    onClick:e=>{if(e.target===e.currentTarget)close()},
    onKeyDown:e=>{if(e.key==='ArrowLeft')step(1);if(e.key==='ArrowRight')step(-1)},
    onTouchStart:e=>{touch.current=e.touches.length===1?e.touches[0]:null},
    onTouchEnd:e=>{const a=touch.current,b=e.changedTouches[0];if(!a||!b)return
      const dx=b.clientX-a.clientX,dy=b.clientY-a.clientY
      if(Math.abs(dx)>60&&Math.abs(dx)>Math.abs(dy)*1.4)step(dx>0?1:-1)}
    },closeButton,
    h('figure',null,h('img',{key:current.src,src:current.src,referrerPolicy:'no-referrer',alt:current.label,onError:()=>{hide(x=>x.concat(current.src));close()}}),h('figcaption',{'aria-live':'polite'},current.label)),
    frames.length>1&&h('div',{className:'photo-controls'},h('button',{onClick:()=>step(-1),'aria-label':'התמונה הקודמת'},art('M4 12H20M14 6L20 12L14 18')),h('bdi',{dir:'ltr'},(index+1)+' / '+frames.length),h('button',{onClick:()=>step(1),'aria-label':'התמונה הבאה'},art('M4 12H20M10 6L4 12L10 18'))))
  const available=[site.transit?.length&&'travel',book.length&&'route',site.features.includes('map')&&(site.transit?.length||book.some(d=>d.items.length))&&'atlas'].filter(Boolean)
  if(links.length>available.length){
    const hasFood=site.features.includes('food')&&book.some(d=>d.items.some(p=>['אוכל','מסעדה','בית קפה'].includes(p.type)))
    if(hasFood)available.push('taste')
    if(links.length>available.length)available.push('tools')
  }
  const bar=h('header',{ref:header,className:'trip-top'+(fixed?' pinned':'')+(menu?' expanded':'')},
    h('div',{className:'top-content'},
      h('button',{className:'wordmark','aria-label':'חזרה לפתיחה',onClick:()=>{setMenu(false);go('begin')}},logo),
      links.length>0&&h('nav',{className:'journey-nav',id:'story','aria-label':'ניווט בטיול'},
        links.map((b,i)=>R.cloneElement(b,{'data-anchor':available[i],onClick:()=>{setMenu(false);b.props.onClick()}}))),
      h('div',{className:'top-actions'},
        links.length>0&&h('button',{className:'trip-menu',ref:toggle,'aria-controls':'story','aria-label':menu?'סגירת התפריט':'תפריט הטיול','aria-expanded':menu,onClick:()=>setMenu(!menu)},menu?cross:art('M3 6H21M3 12H21M3 18H21')),
        mode&&R.cloneElement(mode,{className:'trip-mode',onClick:()=>{setMenu(false);mode.props.onClick()}}))),
    h('i',{ref:meter,className:'reading-meter'}))
  const names=[site.people,site.event].filter(Boolean)
  const count=1+Math.round((Date.parse(site.end)-Date.parse(site.start))/86400000)
  const period=()=>{
   if(!site.start||!(count>0))return ''
   const a=new Date(site.start),b=new Date(site.end)
   if(site.start.slice(0,7)!==site.end.slice(0,7))return h('bdi',{dir:'ltr'},[site.start,site.end].map(d=>d.split('-').reverse().join('.')).join(' – '))
   return h('span',null,h('bdi',{dir:'ltr'},a.getUTCDate()+(count===1?'':'–'+b.getUTCDate())),' ב'+b.toLocaleDateString('he-IL',{month:'long',timeZone:'UTC'})+' '+b.getUTCFullYear())
  }
  const dates=h('div',{className:'journey-dates'},count>0&&h('div',null,art('M4 5H20V21H4ZM4 10H20M8 3V7M16 3V7'),period()),
   count>0&&h('div',null,art('M17 12a5 5 0 1 1-10 0a5 5 0 1 1 10 0M12 1V3M12 21V23M1 12H3M21 12H23M4 4L6 6M18 18L20 20M4 20L6 18M18 6L20 4'),count===1?'יום אחד':count===2?'יומיים':count+' ימים'),
   count>1&&h('div',null,art('M21 13A9 9 0 1 1 11 3A7 7 0 0 0 21 13Z'),count===2?'לילה אחד':count===3?'שני לילות':count-1+' לילות'))
  const cards=!quick&&others.length>0&&h('div',{className:'postcards'+(back?'':' solo'),dir:'ltr'},
    h('svg',{className:'flight-line',viewBox:'0 0 400 166',fill:'none','aria-hidden':true},
      h('path',{d:'M3 155C72 72 153 76 198 104C243 132 269 74 230 64C189 54 176 116 239 114C283 112 315 73 345 41',stroke:'currentColor',strokeWidth:2,strokeDasharray:'6 8',strokeLinecap:'round'}),
      h('path',{d:'M344 21L397 3L383 53L366 37L358 45L358 31Z M358 31L390 10L365 34L358 45Z',fillRule:'evenodd',fill:'currentColor'})),
    [back,others[0]].filter(Boolean).map((f,i)=>h('button',{key:f.src,className:'print print-'+i,'aria-label':'הגדלת תמונה · '+f.label,onClick:()=>setActive(f.src)},
      h('img',{src:f.src,referrerPolicy:'no-referrer',alt:'',onError:()=>hide(x=>x.concat(f.src))}),h('span',{dir:'auto'},f.label))))
  const size=(site.title||site.destination||'').length
  const cover=h('div',{id:'begin',className:'splash'+(size>39?' long-title extra-long':size>20?' long-title':'')+(main?'':' no-image')},
    main&&h('img',{src:main.src,alt:'',className:'backdrop',ref:splash.props.children[0]?.props?.ref,fetchPriority:'high',referrerPolicy:'no-referrer',onError:()=>hide(x=>x.concat(main.src))}),
    h('div',{className:'cover-content'},h('div',{className:'greeting'},
     names.length>0&&!quick&&h('div',{className:'dedication'},heart,h('span',null,names.join(' · '))),title,
     !quick&&art('M2 17 Q103 -5 279 10 Q161 8 61 20Q157 3 266 8','0 0 285 22',{className:'brush',strokeWidth:3.5}),
     subtitle,dates,countdown),cards),
    !quick&&site.destination&&h('div',{className:'cover-place'+((site.title||site.destination).includes(site.destination)?' redundant':'')},art('M19 10C19 15 12 22 12 22S5 15 5 10a7 7 0 0 1 14 0M15 10a3 3 0 1 1-6 0a3 3 0 1 1 6 0'),site.destination),
    !quick&&links.length>0&&h('button',{className:'start',onClick:()=>links[0].props.onClick()},'מתחילים לטייל',art('M12 3V21M6 15L12 21L18 15')))
  // Keep every existing action, tool and section wired to the same trip.
  const enhance=node=>{
    if(Array.isArray(node))return node.map(enhance)
    if(!R.isValidElement(node))return node
    const p=node.props,c=p.children
    if(p.src&&p.loading==='lazy'&&failed.includes(p.src))return null
    if(p.src&&p.loading==='lazy'&&frames.some(f=>f.src===p.src)){
      const label=frames.find(f=>f.src===p.src).label
      return h('button',{key:node.key,className:'photo-click','aria-label':'פתיחת תמונה · '+label,onClick:()=>setActive(p.src)},R.cloneElement(node,{onError:()=>hide(x=>x.concat(p.src))}))
    }
    if(!c||typeof node.type!=='string')return node
    if(p.className==='passcard'&&Array.isArray(c)){
      const [heading,picture,label,detail,...rest]=c
      const t=site.transit[Number(node.key)]
      if(!t)return node
      const when=d=>d?.split('-').reverse().join('.')
      const range=[when(t.date),t.endDate!==t.date&&when(t.endDate)].filter(Boolean).join(' – ')
      return R.cloneElement(node,null,heading,enhance(picture),label,
        range&&h('strong',{dir:'ltr',className:'ticket-day'},range),
        (t.time||t.endTime)&&h('div',{className:'flight-time',dir:'ltr'},t.time,
          t.time&&t.endTime&&art('M2 12H22M15 6L22 12L15 18'),t.endTime),
        ...rest.map(enhance))
    }
    if(node.type==='blockquote')return R.cloneElement(node,null,heart,c)
    if(p.className==='daystrip')return R.cloneElement(node,null,c.map((tab,i)=>R.cloneElement(tab,null,h('strong',null,'יום '+(site.days.findIndex(d=>d.date===book[i].date)+1)),h('small',null,quick?tab.props.children:book[i].city||tab.props.children))))
    if(p.id==='travel')return h('section',{id:'travel',className:'trip-wrap tickets'},h('div',{className:'jheading'},h('span',{dir:'ltr'},'Bon voyage!'),h('h2',null,'יוצאים לדרך')),h('div',{className:'passes'},enhance(c)))
    return R.cloneElement(node,null,enhance(c))
  }
  return h('div',{className:className+' editorial',dir:'rtl',style,ref:host},bar,cover,gallery,...chapters.map(enhance))
}
