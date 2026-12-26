/* DailyPropHub web app service worker: the app shell works offline; feeds are always fetched fresh, with the last copy as a fallback. */
// OneSignal push runs inside this same worker (one service worker per scope); never let it break the app shell
try { importScripts('https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js'); } catch (e) { /* offline or blocked */ }
const SHELL = 'dph-shell-v2';
const FEEDS = 'dph-feeds-v1';
const SHELL_FILES = ['./', 'index.html', 'app.css?v=2', 'app.js?v=2', 'features.js?v=2', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== SHELL && k !== FEEDS).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  // feeds (site or GitHub mirror): network first, last good copy when offline
  if (url.pathname.includes('/feed/v1/')) {
    const key = url.origin + url.pathname;            // ignore the cache-buster
    e.respondWith(fetch(e.request).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(FEEDS).then(c => c.put(key, copy)); }
      return r;
    }).catch(() => caches.open(FEEDS).then(c => c.match(key)).then(r => r || Response.error())));
    return;
  }
  // the app shell: network first so updates show up right away, cache when offline
  if (url.origin === location.origin && url.pathname.startsWith('/web/')) {
    e.respondWith(fetch(e.request).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(SHELL).then(c => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: false }).then(r => r || caches.match('index.html'))));
  }
});
