if (new URL(self.registration.scope).pathname === '/triply/demo/') {
  // Retire the old offline worker once the browser has fetched the new version.
  self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
  self.addEventListener('activate',event=>event.waitUntil((async()=>{
    await self.registration.unregister();
    const keys=await caches.keys();
    await Promise.all(keys.filter(k=>k.startsWith('triply-demo-pt-')).map(k=>caches.delete(k)));
  })()));
} else {
const cacheName='zaznu-demo-pt-c1ab4579c77c6887';
const paths=["./Heebo-OFL.txt","./Notices.txt","./icon-192.png","./icon-512.png","./index.html","./manifest.webmanifest","./assets/index-C_QEOHhl.js","./assets/style-DulPGWqx.css","./photos/airport.webp","./photos/alfama.webp","./photos/atlantic.webp","./photos/bakery.webp","./photos/belem.webp","./photos/boca.webp","./photos/cafe.webp","./photos/cais.webp","./photos/cascais.webp","./photos/chiado.webp","./photos/coffee.webp","./photos/comercio.webp","./photos/cover.webp","./photos/evening.webp","./photos/food0.webp","./photos/food1.webp","./photos/food2.webp","./photos/food3.webp","./photos/food4.webp","./photos/food5.webp","./photos/food6.webp","./photos/food7.webp","./photos/inside.webp","./photos/luzia.webp","./photos/lx.webp","./photos/mist.webp","./photos/mobile.webp","./photos/monastery.webp","./photos/night.webp","./photos/old.webp","./photos/pena.webp","./photos/quinta.webp","./photos/river.webp","./photos/roofs.webp","./photos/rossio.webp","./photos/sintra.webp","./photos/street.webp","./photos/sunset.webp","./photos/timeout.webp","./photos/tram.webp","./"];
self.addEventListener('install',e=>e.waitUntil(caches.open(cacheName).then(c=>c.addAll(paths)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('zaznu-demo-pt-')&&k!==cacheName).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
 const url=new URL(e.request.url);
 if(url.origin===location.origin && !url.pathname.startsWith('/zaznu/demo/'))return;
 if(e.request.method!=='GET'||(url.origin!==location.origin&&!['cdn.jsdelivr.net','fonts.googleapis.com','fonts.gstatic.com'].includes(url.hostname)))return;
 e.respondWith((async()=>{
  const c=await caches.open(cacheName);
  const hit=await c.match(e.request);if(hit)return hit;
  try{const r=await fetch(e.request);if(r.ok||r.type==='opaque')await c.put(e.request,r.clone());return r}
  catch(err){if(e.request.mode==='navigate')return c.match('./index.html');throw err}
 })())
});
}
