'use strict';

// Install the hub, current artwork and bundled arcade editions as one release.
const BUILD = '2026123002-tumble2';
const CACHE = 'sg-mobile-arcade-' + BUILD;
const scope = self.registration.scope;
const paths = [
  "mac/colossus-lan.html",
  "assets/colossus-current.png",
  "games/m5-vehicle-test/rush-019-0.part",
  "games/m5-vehicle-test/rush-019-1.part",
  "games/m5-vehicle-test/rush-019-2.part",
  "games/m5-vehicle-test/rush-019-3.part",
  "games/m5-vehicle-test/rush-019-4.part",

  "games/tumble-rush/index.html",
  "games/tumble-rush/mac.html",
  "games/m5-vehicle-test/index.html",
  "games/m5-vehicle-test/esBody-003-2.js",
  "games/clash/index.html",
  "games/ko/index.html",
  "games/ko/mac.html",
  "games/afterburn-league/index.html",
  "games/afterburn-league/mobile.html",
  "games/afterburn-league/mac.html",
  "games/stowaway/index.html",
  "games/stowaway/multiplayer.js",
  "assets/ai-chatgpt.png",
  "assets/ai-claude.png",
  "games/kitchen-riot/index.html",
  "games/tiny-hide-and-seek/index.html",
  "games/tiny-hide-and-seek/three.module.js",
  "index.html",
  "hub.css",
  "phone/touch.css",
  "hub.js",
  "catalog.js",
  "manifest.webmanifest",
  "assets/sg-logo.png",
  "assets/sg-180.png",
  "assets/sg-192.png",
  "assets/sg-512.png",
  "games/mobile/platform.js",
  "games/mobile/arcade.js",
  "games/mobile/arcade.css",
  "games/mobile/arcade-themes.css",
  "games/slice-master/index.html",
  "games/slice-master/game.js",
  "games/highway-rush/index.html",
  "games/highway-rush/game.js",
  "games/color-switch/index.html",
  "games/color-switch/game.js",
  "games/hole-city/index.html",
  "games/hole-city/game.js",
  "games/burger-rush/index.html",
  "games/burger-rush/game.js",
  "games/slice-master/paradise.jpg",
  "games/highway-rush/highway-art.js",
  "games/hole-city/city-art.js",
  "games/hole-city/district.js",
  "games/burger-rush/burger-art.js",
  "assets/tumble-rush-current.webp",
  "assets/m5-vehicle-test-current.webp",
  "assets/clash-current.webp",
  "assets/ko-current.webp",
  "assets/afterburn-league-current.webp",
  "assets/stowaway-current.webp",
  "assets/kitchen-riot-current.webp",
  "assets/overdrive-current.webp",
  "assets/overdrive-ii-current.webp",
  "assets/overdrive-iii-current.webp",
  "assets/overdrive-iv-current.webp",
  "assets/tiny-hide-and-seek-current.webp",
  "assets/slice-master-current.webp",
  "assets/highway-rush-current.webp",
  "assets/color-switch-current.webp",
  "assets/hole-city-current.webp",
  "assets/burger-rush-current.webp",
  "assets/little-garden-current.webp",
  "assets/ben10-open-world-current.webp",
  "assets/foamfall-current.webp",
  "assets/fus-current.webp",
  "assets/armor-dynasty-current.webp",
  "assets/gp-current.webp",
  "assets/eight-ball-current.webp",
  "assets/apex-circuit-current.webp",
  "assets/second-chance-current.webp",
  "assets/blacktide-current.webp",
  "assets/police-patrol-simulator-current.webp",
  "assets/redwood-current.webp",
  "assets/world-conquest-current.webp",
  "assets/president-simulator-current.webp",
  "assets/motor-dynasty-current.webp",
  "assets/traffic-jam-simulator-current.webp",
  "assets/minecraft-kingdoms-current.webp",
  "assets/estuary-current.webp",
  "assets/world-forge-current.webp",
  "assets/alive-current.webp",
  "assets/pitchside-current.webp",
  "assets/fus-xi-current.webp",
  "assets/echo-current.webp",
  "assets/the-collector-current.webp",
  "assets/overdrive-v-current.webp",
  "assets/ufc-current.webp",
  "games/ufc/index.html"
];
const installed = new Set(paths);
const shell = new Set(['index.html','catalog.js','hub.js','hub.css','manifest.webmanifest']);
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll([...shell].map(path => new Request(new URL(path, scope), {cache:'reload'})));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const stale = (await caches.keys()).filter(key => key.startsWith('sg-mobile-arcade-') && key !== CACHE);
    await Promise.all(stale.map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || !req.url.startsWith(scope)) return;
  const url = new URL(req.url);
  if (url.searchParams.has('sg-check')) return;
  const path = url.pathname.slice(new URL(scope).pathname.length);
  const key = !path ? 'index.html'
    : path.endsWith('/') && installed.has(path+'index.html') ? path+'index.html' : path;
  if (!installed.has(key)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const local = () => cache.match(new URL(key,scope));
    // Online navigation and refresh always discover new releases; offline still works.
    const fresh = shell.has(key) || url.searchParams.has('sg-refresh') ||
      (url.searchParams.has('v') && url.searchParams.get('v') !== BUILD);
    if (!fresh) {
      const hit = await local();
      if (hit) return hit;
    }
    try {
      const response = await fetch(new Request(req, {cache:'no-cache'}));
      return response.ok ? response : await local() || response;
    } catch {
      return await local() || Response.error();
    }
  })());
});

