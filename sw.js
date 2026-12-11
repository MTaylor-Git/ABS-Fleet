// Service worker: keeps the app working offline. Network first for the app's
// own files (so a new version shows as soon as it is online), the saved copy
// when offline. Google sign-in and Drive calls are never cached.
const CACHE = 'abs-fleet-v14';
const SHELL = [
  './', 'index.html', 'config.js', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/model.js', 'js/db.js', 'js/store.js', 'js/drive.js', 'js/sync.js', 'js/excel.js', 'js/icons.js', 'js/zip.js', 'js/qr.js', 'js/print.js', 'js/images.js', 'js/inbox.js', 'js/pdfview.js',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/icon-maskable-512.png',
  'icons/vehicles/truck.webp', 'icons/vehicles/trailer.webp', 'icons/vehicles/box.webp', 'icons/vehicles/van.webp', 'icons/vehicles/car.webp',
  'vendor/exceljs.min.js', 'vendor/qrcode.js'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  // The big libraries (Excel 900 KB, PDF viewer 1.8 MB) rarely change: cache
  // first, saved the first time they are used.
  if (url.pathname.endsWith('/vendor/exceljs.min.js') || url.pathname.includes('/vendor/pdfjs/')) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); return res; })));
    return;
  }
  // Always ask the server whether a file changed (cheap: an unchanged file
  // answers 304), instead of trusting the browser's 10-minute HTTP cache, so
  // a new version shows on the next open.
  const fresh = req.mode === 'navigate'
    ? fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' })
    : fetch(new Request(req, { cache: 'no-cache' }));
  e.respondWith(
    fresh.then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || (req.mode === 'navigate' ? caches.match('index.html') : Response.error())))
  );
});
