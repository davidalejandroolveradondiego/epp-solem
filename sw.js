// Service worker: la app abre sin señal; las fotos ya vistas quedan guardadas; envía pendientes al recuperar internet.
importScripts('config.js', 'sync-core.js');
const VERSION = 'epp-solem-v15';
const SHELL = ['./', 'index.html', 'styles.css', 'app.js', 'config.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'logo.jpg', 'sync-core.js', 'acc-reqs.js', 'qrcode.js', 'qrcard.js', 'jsqr.js', 'qr.html'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION && k !== 'epp-img').map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // la API (Apps Script) nunca se cachea
  if (url.hostname.includes('script.google.com') || url.hostname.includes('googleusercontent.com') && url.pathname.includes('macros')) return;
  // fotos de Drive y fuentes: primero caché
  if (url.hostname.includes('drive.google.com') || url.hostname.includes('googleusercontent.com') || url.hostname.includes('fonts.g')) {
    e.respondWith(caches.open('epp-img').then(async c => {
      const hit = await c.match(req);
      if (hit) return hit;
      try { const r = await fetch(req); if (r && (r.ok || r.type === 'opaque')) c.put(req, r.clone()); return r; } catch (err) { return hit || Response.error(); }
    }));
    return;
  }
  // app: red primero (para recibir actualizaciones), caché si no hay señal
  if (url.origin === location.origin) {
    e.respondWith(fetch(req, { cache: 'no-cache' }).then(r => { if (r.ok) caches.open(VERSION).then(c => c.put(req, r.clone())); return r; })
      .catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('index.html'))));
  }
});

// Al recuperar internet (aunque la app esté cerrada), el navegador despierta este evento y se envían los pendientes.
self.addEventListener('sync', e => {
  if (e.tag !== 'epp-push') return;
  e.waitUntil(EPPSync.push().then(async r => {
    const cs = await self.clients.matchAll({ includeUncontrolled: true });
    cs.forEach(c => c.postMessage('epp-pushed'));
    if (await EPPSync.pending()) throw new Error('pendientes'); // pide reintento
  }));
});
self.addEventListener('message', e => { if (e.data === 'epp-sync-now') EPPSync.push().catch(() => { }); });
