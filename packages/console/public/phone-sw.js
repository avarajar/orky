// Orky's phone service worker: it makes the phone layout installable, keeps its shell so the app still opens
// (and says the Mac is not reachable) while the Mac sleeps, and shows push notifications. It never keeps
// anything from /api: what a session says is always read from Orky now, or not at all.
const SHELL = 'orky-phone-shell-v1'

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(['/phone', '/phone.webmanifest', '/orky-180.png', '/favicon.svg'])).catch(() => {}).then(() => self.skipWaiting()))
})
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('orky-phone-') && k !== SHELL).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()))
})

const shellAsset = (url) => url.pathname.startsWith('/assets/') || url.pathname.startsWith('/shared/')
  || ['/phone.webmanifest', '/orky-180.png', '/favicon.svg'].includes(url.pathname)

// the network first, so a new Orky's console shows at once; the kept copy only when the Mac does not answer
async function networkFirst(request, cacheKey) {
  const cache = await caches.open(SHELL)
  try {
    const res = await fetch(request)
    if (res.ok) cache.put(cacheKey ?? request, res.clone())
    return res
  } catch (err) {
    const kept = await cache.match(cacheKey ?? request)
    if (kept) return kept
    throw err
  }
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return
  // every place of the phone layout is the same page
  if (event.request.mode === 'navigate' && url.pathname.startsWith('/phone')) {
    event.respondWith(networkFirst(event.request, '/phone'))
  } else if (shellAsset(url)) {
    event.respondWith(networkFirst(event.request))
  }
})

// the payload is only { title, body, url }: which session and why, never what it wrote
self.addEventListener('push', (event) => {
  let data = {}
  try { data = event.data ? event.data.json() : {} } catch { data = {} }
  const title = typeof data.title === 'string' ? data.title : 'Orky'
  const url = typeof data.url === 'string' && data.url.startsWith('/phone') ? data.url : '/phone'
  event.waitUntil(self.registration.showNotification(title, {
    body: typeof data.body === 'string' ? data.body : 'needs you',
    icon: '/orky-180.png',
    badge: '/orky-180.png',
    tag: url,
    data: { url },
  }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = (event.notification.data && event.notification.data.url) || '/phone'
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
    for (const w of windows) {
      if ('focus' in w) { w.navigate(url).catch(() => {}); return w.focus() }
    }
    return self.clients.openWindow(url)
  }))
})
