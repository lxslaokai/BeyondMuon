'use strict';
// Install is the only cache writer. Never cache arbitrary responses from the running service.
const prefix='beyondmuon-public-', version=prefix+'v10.2-public-1';
const files=['/','/style.css','/mobile.css','/icons.js','/app.js','/mobile.js',
  '/evidence.js','/lens.js','/lens-ui.js','/desk.js','/reading.css','/topics.js','/review.mjs','/review-ui.mjs',
  '/innovation.mjs','/innovation-ui.mjs','/batch.mjs','/batch-ui.mjs','/mechanism.mjs','/mechanism-ui.mjs',
  '/manifest.webmanifest','/icon-192.png','/icon-512.png','/sample.json','/v5.json'];
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(version);
  await cache.addAll(files.map(path=>new Request(path,{cache:'reload',redirect:'error',credentials:'omit'})));
  await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const name of await caches.keys()){
    if(name.startsWith(prefix)&&name!==version)await caches.delete(name);
  }
  await self.clients.claim();
})()));
self.addEventListener('message',event=>{
  if(event.data!=='check-public-cache'||!event.ports[0])return;
  event.waitUntil((async()=>{
    const cache=await caches.open(version);
    const paths=new Set((await cache.keys()).map(request=>request.url));
    event.ports[0].postMessage(files.every(path=>paths.has(new URL(path,self.location.origin).href)));
  })().catch(()=>event.ports[0].postMessage(false)));
});
self.addEventListener('fetch',event=>{
  const request=event.request, url=new URL(request.url);
  if(request.method!=='GET'||url.origin!==self.location.origin||url.search||!files.includes(url.pathname))return;
  event.respondWith(fetch(request).catch(async()=>{
    const cached=await (await caches.open(version)).match(request);
    return cached||Response.error();
  }));
});
