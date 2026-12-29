// CACHE and SHELL are supplied at build time. Cache only our fixed public shell.
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys())
        if (name.startsWith('ripple-markdown-shell-') && name !== CACHE) await caches.delete(name);
      await self.clients.claim();
    })(),
  );
});
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  const scope = self.registration.scope;
  if (!url.href.startsWith(scope)) return;
  const path = url.pathname.slice(new URL(scope).pathname.length) || 'index.html';
  if (SHELL.includes(path))
    event.respondWith(
      caches
        .open(CACHE)
        .then(async (cache) => (await cache.match(scope + path)) ?? fetch(event.request)),
    );
});
