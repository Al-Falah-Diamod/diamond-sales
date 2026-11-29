/* Service worker: app shell works offline. API calls (POST) always go to the network. */
const VERSION = 'df-v1.4.1';
const SHELL = ['./', './index.html', './styles.css', './config.js', './i18n.js', './core.js', './api.js', './app.js', './invoice.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'];
const LAZY = ['./lib/exceljs.min.js', './lib/pdf.min.js', './lib/pdf.worker.min.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  // network-first for the shell (so updates arrive), cache fallback when offline
  // cache: 'no-cache' = always ask GitHub if the file changed (else the phone's HTTP cache can serve an old app for ~10 min)
  e.respondWith(fetch(req, { cache: 'no-cache' }).then(res => {
    if (res.ok && (SHELL.some(p => url.pathname.endsWith(p.replace('./', '/'))) || LAZY.some(p => url.pathname.endsWith(p.replace('./', '/'))) || url.pathname.endsWith('/'))) {
      const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy));
    }
    return res;
  }).catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('./index.html'))));
});
