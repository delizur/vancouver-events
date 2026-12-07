// Service worker: makes the app installable and usable offline.
// - App files: served from the cache straight away, refreshed in the
//   background (so a new version shows up on the next launch).
// - events.json: always fetched fresh when online; the last copy is used
//   offline.

const CACHE = 've-app-v36';
const DATA = 've-data-v1';
const SHELL = [
  './', 'index.html', 'app.css', 'manifest.webmanifest',
  'js/app.js', 'js/format.js', 'js/calendar.js', 'js/icons.js', 'js/store.js', 'js/config.js', 'js/lock.js', 'js/crypto.js', 'js/gcal.js', 'js/pager.js', 'js/places.js', 'js/auth.js', 'js/sync.js', 'js/suggest.js', 'js/shared/corrections.js', 'js/shared/dedupe.js', 'js/shared/removals.js', 'js/areas.js', 'js/shared/ics.js', 'js/shared/time.js',
  'icons/icon.svg', 'icons/icon-192.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== DATA).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  if (url.pathname.includes('/data/')) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(DATA).then((c) => c.put(url.pathname, copy));
          }
          return res;
        })
        .catch(() => caches.open(DATA).then((c) => c.match(url.pathname)).then((r) => r || Response.error())),
    );
    return;
  }

  // Shared links arrive as ./?share-target&...: answer with the app page.
  const key = url.searchParams.has('share-target') ? new Request(new URL('./', self.registration.scope)) : req;
  event.respondWith(
    caches.open(CACHE).then(async (c) => {
      const hit = await c.match(key, { ignoreSearch: url.searchParams.has('share-target') });
      const fresh = fetch(req).then((res) => {
        if (res.ok && !url.searchParams.has('share-target')) c.put(req, res.clone());
        return res;
      }).catch(() => hit);
      return hit || fresh;
    }),
  );
});
