// AR31: offline support. Caches only this app's own files (network first, so updates arrive
// as soon as you are online) and the versioned code libraries it loads (cache first).
// Quotes, option chains and relay calls are never intercepted or stored.
const CACHE = 'colorlab-v1';
const LIBRARY_HOSTS = ['cdn.tailwindcss.com', 'esm.sh', 'unpkg.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];
const store = (req, res) => { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); return res; };

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (/\.mp4$/i.test(url.pathname)) return; // media streams straight from the network
  if (url.origin === self.location.origin) {
    e.respondWith(fetch(req).then(res => (res.ok ? store(req, res) : res)).catch(() => caches.match(req, { ignoreSearch: true })));
  } else if (LIBRARY_HOSTS.includes(url.hostname)) {
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => (res.ok || res.type === 'opaque' ? store(req, res) : res))));
  }
});
