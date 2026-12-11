// Service worker: keeps the whole site (code, fonts, data and photos)
// available offline. The build fills in the file list and a version hash;
// a new version replaces the old cache when the site is next opened online.

const VERSION = 'f1d8c575cdaa';
const FILES = [
 "./",
 "./css/app.css",
 "./data/locked.json",
 "./fonts/OFL-Newsreader.txt",
 "./fonts/newsreader-latin-ext-opsz-normal.woff2",
 "./fonts/newsreader-latin-opsz-italic.woff2",
 "./fonts/newsreader-latin-opsz-normal.woff2",
 "./icons/apple-touch-icon.png",
 "./icons/icon-192.png",
 "./icons/icon-512.png",
 "./icons/icon-maskable-512.png",
 "./icons/icon.svg",
 "./index.html",
 "./js/branches-view.js",
 "./js/branches.js",
 "./js/decide.js",
 "./js/estimates.js",
 "./js/forms.js",
 "./js/formsend.js",
 "./js/imgview.js",
 "./js/kinship.js",
 "./js/layout.js",
 "./js/lock.js",
 "./js/main.js",
 "./js/map-view.js",
 "./js/model.js",
 "./js/newsince.js",
 "./js/pages.js",
 "./js/person.js",
 "./js/places.js",
 "./js/questions.js",
 "./js/sheet.js",
 "./js/sides.js",
 "./js/sources-view.js",
 "./js/sources.js",
 "./js/suggest.js",
 "./js/timeline-view.js",
 "./js/timeline.js",
 "./js/today-view.js",
 "./js/today.js",
 "./js/tree-view.js",
 "./js/ui.js",
 "./js/world-view.js",
 "./js/world.js",
 "./manifest.webmanifest",
 "./vendor/leaflet/LICENSE",
 "./vendor/leaflet/SOURCE.txt",
 "./vendor/leaflet/images/layers-2x.png",
 "./vendor/leaflet/images/layers.png",
 "./vendor/leaflet/images/marker-icon-2x.png",
 "./vendor/leaflet/images/marker-icon.png",
 "./vendor/leaflet/images/marker-shadow.png",
 "./vendor/leaflet/leaflet.css",
 "./vendor/leaflet/leaflet.js"
];
const CACHE = `family-tree-${VERSION}`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('family-tree-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// The page and the data: try the network first so updates show, fall back
// to the cache offline. Everything else: cache first.
const FRESH = /(\/|index\.html|tree\.json|locked\.json)$/;

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  const url = new URL(req.url);
  if (FRESH.test(url.pathname)) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
          return res;
        })
        .catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match('./index.html'))),
    );
    return;
  }
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    })),
  );
});
