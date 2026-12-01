const offlineCache='semester-desk-offline-v4';
const shellPath='/offline-shell';
self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(offlineCache);
    await cache.add(shellPath);
    await self.skipWaiting();
  })());
});
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    for (const key of await caches.keys()) {
      if (key.startsWith('semester-desk-offline-') && key!==offlineCache) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if (event.request.mode!=='navigate' || event.request.method!=='GET' || url.origin!==self.location.origin ||
      !['/','/offline-tasks'].includes(url.pathname) || url.searchParams.has('code') || url.searchParams.has('sign_in')) return;
  event.respondWith((async()=>{
    try {return await fetch(event.request);}
    catch {
      const cache=await caches.open(offlineCache);
      return await cache.match(shellPath) || Response.error();
    }
  })());
});

self.addEventListener('push',event=>{
  event.waitUntil((async()=>{
    let message;
    try {message=event.data?.json();} catch {}
    await self.registration.showNotification(message?.title || 'Semester Desk',{
      body:message?.body || 'Open Semester Desk to check your reminders.',tag:message?.tag || 'semester-desk'
    });
  })());
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil((async()=>{
    const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const existing=windows.find(client=>new URL(client.url).origin===self.location.origin && new URL(client.url).pathname==='/');
    if(existing) await existing.focus();
    else await self.clients.openWindow('/');
  })());
});
