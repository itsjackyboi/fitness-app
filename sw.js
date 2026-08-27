/* Service worker.
 *
 * Its only job is making the app shell available with no network. It never
 * touches IndexedDB — your logged data is not its business, and conflating the
 * two is how caching bugs turn into data-loss bugs.
 *
 * Every path is derived from the worker's own location, so this file is correct
 * at https://user.github.io/fitness-app/ and at a domain root without edits.
 */

const VERSION = 'v1';
const BASE = new URL('./', self.location).pathname;
const CACHE = 'forever-workout-' + VERSION;

const SHELL = [
  '', 'index.html', 'app.css', 'manifest.webmanifest',
  'src/app.js', 'src/db.js', 'src/state.js', 'src/format.js', 'src/blocks.js',
  'src/nutrition.js', 'src/timer.js', 'src/backup.js', 'src/charts.js',
  'src/data/exercises.js', 'src/data/templates.js',
  'src/views/today.js', 'src/views/log.js', 'src/views/trend.js',
  'src/views/guide.js', 'src/views/plan.js', 'src/views/settings.js',
  'fonts/oswald.woff2', 'fonts/roboto-mono.woff2',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png'
].map((p) => BASE + p);

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    /* Added one at a time: a single 404 must not abandon the whole precache and
     * leave the app with no offline shell at all. */
    await Promise.all(SHELL.map(async (url) => {
      try { await cache.add(new Request(url, { cache: 'reload' })); }
      catch (err) { console.warn('[sw] could not precache', url, err); }
    }));
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('forever-workout-') && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  /* Navigations always resolve to the cached shell — this is what makes the app
   * open in airplane mode, and what stops a deep link 404ing on Pages. */
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(BASE + 'index.html') || await cache.match(BASE);
      if (cached) {
        /* Refresh in the background; never block the open on the network. */
        fetch(req).then((res) => { if (res && res.ok) cache.put(BASE + 'index.html', res.clone()); }).catch(() => {});
        return cached;
      }
      try { return await fetch(req); }
      catch (_) { return new Response('<h1>Offline</h1><p>Open the app once with a connection to finish installing.</p>',
        { headers: { 'Content-Type': 'text/html' } }); }
    })());
    return;
  }

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req);
    if (cached) return cached;
    try {
      const res = await fetch(req);
      if (res && res.ok && res.type === 'basic') cache.put(req, res.clone());
      return res;
    } catch (err) {
      return cached || Response.error();
    }
  })());
});
