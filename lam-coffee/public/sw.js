// Service worker LAM COFFEE: chỉ cache vỏ giao diện tĩnh.
// KHÔNG cache /api (số dư, giao dịch, PII), KHÔNG xếp hàng thanh toán offline.
const VERSION = 'lam-v2';
const SHELL = ['/offline.html', '/css/fonts.css', '/css/style.css', '/css/brand.css', '/css/app.css', '/icons/icon.svg', '/manifest.webmanifest'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/')) return; // luôn đi mạng, không cache
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).catch(() => caches.match('/offline.html')));
    return;
  }
  if (SHELL.includes(url.pathname)) {
    // network-first cho tài nguyên tĩnh để luôn có bản mới; fallback cache khi mất mạng.
    e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request)));
  }
});
