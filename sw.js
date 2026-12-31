const CACHE="cafe-quetzal-v27-envio-gratis-2kg";
self.addEventListener("install",e=>{e.waitUntil((async()=>{
  const cache=await caches.open(CACHE);
  try{ const r=await fetch("/",{cache:"reload"}); if(r.ok) await cache.put("/",r); }catch(err){}
  await cache.addAll(["/manifest.webmanifest","/assets/icon-192.png","/assets/icon-512.png"]).catch(()=>{});
  await self.skipWaiting();
})())});
self.addEventListener("activate",e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener("fetch",e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=="GET"||u.origin!==location.origin) return;
  if(/\.(mp4|mp3)$/i.test(u.pathname)) return; // medios grandes: directo de red
  if(e.request.mode==="navigate"||u.pathname==="/"||u.pathname.endsWith(".html")){
    // network-first sin caché HTTP: al recargar siempre llega el index nuevo (Jarvis, música, pago)
    e.respondWith(fetch(e.request,{cache:"no-store"}).then(r=>{const c=r.clone();caches.open(CACHE).then(cache=>cache.put("/",c));return r}).catch(()=>caches.match("/")));
    return;
  }
  e.respondWith(caches.match(e.request).then(hit=>hit||fetch(e.request).then(r=>{if(r.ok){const c=r.clone();caches.open(CACHE).then(cache=>cache.put(e.request,c))}return r})));
});
