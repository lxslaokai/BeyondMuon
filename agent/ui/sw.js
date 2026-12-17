'use strict';
// Install is the only cache writer. Never cache arbitrary responses from the running service.
const prefix='beyondmuon-public-', version=prefix+'v6-1';
const files=['/','/style.css','/mobile.css','/icons.js','/app.js','/mobile.js',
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
self.addEventListener('fetch',event=>{
  const request=event.request, url=new URL(request.url);
  if(request.method!=='GET'||url.origin!==self.location.origin||url.search||!files.includes(url.pathname))return;
  event.respondWith(fetch(request).catch(async()=>{
    const cached=await (await caches.open(version)).match(request);
    return cached||Response.error();
  }));
});
