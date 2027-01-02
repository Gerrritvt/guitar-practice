// Maakt de app offline bruikbaar. Eerst het netwerk (zo krijg je altijd de
// nieuwste versie), bij geen verbinding de bewaarde kopie.
const CACHE = 'gitaar-v2';
const FILES = [
  './', 'css/app.css', 'manifest.webmanifest',
  'js/app.js', 'js/audio.js', 'js/changes.js', 'js/chords.js', 'js/looper.js', 'js/picking.js',
  'js/progress.js', 'js/song.js', 'js/sources.js', 'js/store.js', 'js/style.js', 'js/timeline.js', 'js/tools.js', 'js/ui.js',
  'vendor/signalsmith-stretch.mjs',
  'fonts/barlow-latin-400-normal.woff2', 'fonts/barlow-latin-600-normal.woff2',
  'fonts/barlow-semi-condensed-latin-600-normal.woff2', 'fonts/zilla-slab-latin-600-normal.woff2',
  'fonts/figtree-latin-400-normal.woff2', 'fonts/figtree-latin-600-normal.woff2',
  'fonts/nunito-latin-400-normal.woff2', 'fonts/nunito-latin-700-normal.woff2',
  'fonts/fredoka-latin-600-normal.woff2',
  'icons/icon.svg', 'icons/icon-192.png',
];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)));
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith((async () => {
    try {
      const res = await fetch(e.request, { cache: 'no-cache' });
      if (res.ok && !url.search) (await caches.open(CACHE)).put(e.request, res.clone());
      return res;
    } catch (err) {
      const hit = await caches.match(e.request, { ignoreSearch: true });
      if (hit) return hit;
      throw err;
    }
  })());
});
