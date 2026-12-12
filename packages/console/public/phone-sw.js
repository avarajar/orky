// Orky's phone service worker: it makes the phone layout installable; push handlers come later.
// It caches nothing, so the phone always shows what Orky answers now, or that it does not answer.
self.addEventListener('install', () => { self.skipWaiting() })
self.addEventListener('activate', (event) => { event.waitUntil(self.clients.claim()) })
