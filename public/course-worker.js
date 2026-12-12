if (self.shell) {
  const scope = self.registration.scope;
  const prefix = 'todo:'+scope+':';
  const name = prefix+self.shell.version;
  const assets = self.shell.assets.map(file=>new URL(file,scope).href);
  const index = new URL('index.html',scope).href;
  self.addEventListener('install',event=>event.waitUntil((async()=>{
    const cache = await caches.open(name);
    await cache.addAll(assets.map(url=>new Request(url,{cache:'reload'})));
  })()));
  self.addEventListener('activate',event=>event.waitUntil((async()=>{
    for (const k of await caches.keys()) if (k.startsWith(prefix) && k!==name) await caches.delete(k);
  })()));
  self.addEventListener('fetch',event=>{
    const {method,url,mode} = event.request;
    if (method!=='GET') return;
    const key = mode==='navigate' && url===scope ? index : url;
    if (!assets.includes(key)) return;
    event.respondWith(caches.open(name).then(async cache=>await cache.match(key) || fetch(event.request)));
  });
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('push', event => {
  let data;
  try { data = event.data?.json(); } catch { return; }
  if (typeof data?.title !== 'string' || typeof data.body !== 'string') return;
  event.waitUntil(self.registration.showNotification(data.title, {
    body: data.body,
    icon: new URL('app-icon-192.png', self.registration.scope).href,
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = new URL('?courses=1', self.registration.scope).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const active = windows.find(client => client.url === url);
    if (active) await active.focus();
    else await self.clients.openWindow(url);
  })());
});
