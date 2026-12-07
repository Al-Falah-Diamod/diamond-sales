/* Service worker: app shell works offline. API calls (POST) always go to the network. */
const VERSION = 'df-v1.4.14';
const SHELL = ['./', './index.html', './styles.css', './config.js', './i18n.js', './core.js', './api.js', './app.js', './invoice.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'];
const LAZY = ['./lib/exceljs.min.js', './lib/pdf.min.js', './lib/pdf.worker.min.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  const isShell = SHELL.some(p => url.pathname.endsWith(p.replace('./', '/'))) || LAZY.some(p => url.pathname.endsWith(p.replace('./', '/'))) || url.pathname.endsWith('/');
  // app files: answer at once from the phone's copy, and fetch the newest copy in the background
  // (cache: 'no-cache' asks GitHub every time, so an update shows on the next open)
  const refresh = fetch(req, { cache: 'no-cache' }).then(res => {
    if (res.ok && isShell) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
    return res;
  });
  if (!isShell) { e.respondWith(refresh.catch(() => caches.match(req, { ignoreSearch: true }))); return; }
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(hit => {
    if (hit) { e.waitUntil(refresh.catch(() => null)); return hit; }
    return refresh.catch(() => caches.match('./index.html'));
  }));
});
