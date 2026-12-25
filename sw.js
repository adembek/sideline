// Keeps the app itself available offline. Scores are never cached here.
const V = 'demsports-14', FILES = ['./', 'index.html', 'styles.css', 'app.js', 'api.js', 'alerts.js', 'gamecast.js', 'backup.js', 'teams.js', 'colleges.js', 'logo-180.png', 'logo-512.png', 'manifest.webmanifest'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== V && x !== 'demsports-data' && x !== 'demsports-mine').map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => { const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || /^\/(espn|push|alt)\//.test(u.pathname)) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); caches.open(V).then(x => x.put(e.request, c)); } return r; }).catch(() => caches.match(e.request))); });

// Lock screen alerts
self.addEventListener('push', e => { let m = {}; try { m = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(m.title || 'DemSports', { body: m.body || '', tag: m.tag, icon: 'logo-180.png', data: { url: m.url || './' } })); });
self.addEventListener('notificationclick', e => { e.notification.close(); const url = new URL(e.notification.data?.url || './', self.registration.scope).href;
  e.waitUntil((async () => { const [c] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (c) { c.postMessage({ go: new URL(url).hash }); return c.focus(); } return self.clients.openWindow(url); })()); });
