'use strict';
/* Keeps a copy of the app on the phone, so it opens with no signal.
   Each time the app starts online, this checks the site for newer files and
   swaps them in together. There is no version number to change.             */

const CACHE = 'gym-log-files';
const FILES = ['./', 'styles.css', 'exercises.js', 'storage.js', 'lock.js', 'app.js', 'routines.js', 'body.js', 'progress.js', 'notes.js', 'celebrate.js', 'manifest.webmanifest',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];

const download = () => Promise.all(FILES.map(async f => {
  const res = await fetch(f, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${f}: ${res.status}`);
  // Marked no-cache so the browser never mixes its own older copy of one file
  // with newer copies of the others.
  const headers = new Headers(res.headers);
  headers.set('Cache-Control', 'no-cache');
  return [f, new Response(await res.blob(), { status: 200, headers })];
}));

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const files = await download();
    const cache = await caches.open(CACHE);
    await Promise.all(files.map(([f, res]) => cache.put(f, res)));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(request.mode === 'navigate' ? './' : request, { ignoreSearch: true });
    return hit || fetch(request);
  })());
});

self.addEventListener('message', event => {
  if (event.data !== 'check') return;
  event.waitUntil((async () => {
    let files;
    try { files = await download(); } catch { return; }      // offline, try next time
    const cache = await caches.open(CACHE);
    let changed = false;
    for (const [f, res] of files) {
      const old = await cache.match(f);
      if (!old || (await old.text()) !== (await res.clone().text())) changed = true;
    }
    if (!changed) return;
    await Promise.all(files.map(([f, res]) => cache.put(f, res)));
    event.source.postMessage('updated');
  })());
});
