// Offline cache for the app shell. Bump VERSION when files change.
const VERSION = 'tilawat-1.20.0'; // keep equal to APP_VERSION in js/version.js
const SHELL = ['./', 'index.html', 'app.css', 'manifest.webmanifest',
  'js/main.js', 'js/version.js', 'js/viz.js', 'js/state.js', 'js/idb.js', 'js/media.js', 'js/audio.js', 'js/render.js', 'js/preview.js', 'js/timeline.js', 'js/export.js', 'js/framesrc.js', 'js/wmlearn.js', 'js/refmatch.js', 'js/denoise.js', 'js/trans.js', 'vendor/rnnoise/rnnoise.js', 'vendor/rnnoise/rnnoise.wasm', 'vendor/amr/decode-amr.js', 'vendor/amr/src/amr.wasm.js',
  'vendor/mp4box.all.min.js', 'vendor/mp4-muxer.js', 'vendor/lame.min.js', 'vendor/kalpurush.woff2', 'vendor/amiri-quran.woff2', 'js/ayah.js', 'js/command.js', 'js/fxchain.js', 'js/gfx.js', 'js/thumb.js', 'js/kf.js', 'js/words.js', 'js/templates.js', 'js/dsp.js', 'vendor/webm-muxer.js', 'vendor/quran/index.json', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (u.origin === location.origin) {
    // network first so updates arrive, cache as fallback for offline use
    e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(VERSION).then(k => k.put(e.request, c)); return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
  } else if (/fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)) {
    e.respondWith(caches.match(e.request).then(m => m || fetch(e.request).then(r => { const c = r.clone(); caches.open(VERSION).then(k => k.put(e.request, c)); return r; })));
  }
});
