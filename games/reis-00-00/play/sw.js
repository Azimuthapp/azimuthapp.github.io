const cacheName = 'azimuth-reis-web-landscape-v3';
const files = ["art.js", "assets/azimuth.png", "assets/band.webp", "assets/battle.webp", "assets/breaker.webp", "assets/carousel.webp", "assets/chart.webp", "assets/coast10.webp", "assets/coast6.webp", "assets/coast7.webp", "assets/coast8.webp", "assets/coast9.webp", "assets/dizzy.webp", "assets/fjord.webp", "assets/launch.webp", "assets/port2.webp", "assets/port3.webp", "assets/port4.webp", "assets/port5.webp", "assets/raiders.webp", "assets/rogues.webp", "assets/santa.webp", "assets/spark.webp", "assets/stations.webp", "assets/steamer.webp", "assets/tower.webp", "assets/tree.webp", "atlas.js", "battle.js", "game.js", "game.webmanifest", "index.html", "intro.js", "music.js", "santa.js", "shipyard.js", "style.css", "touch-icon.png", "touch.js", "voyages.js"];
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll(files.map(file => new Request(file, {cache:'reload'})));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('azimuth-reis-web-') && key !== cacheName) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || !event.request.url.startsWith(self.registration.scope)) return;
  const request = event.request.mode === 'navigate' ? new URL('index.html', self.registration.scope).href : event.request;
  event.respondWith(caches.open(cacheName).then(async cache => (await cache.match(request)) || fetch(event.request)));
});
