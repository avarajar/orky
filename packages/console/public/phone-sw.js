// Orky's phone service worker: it makes the phone layout installable and shows push notifications.
// It caches nothing, so the phone always shows what Orky answers now, or that it does not answer.
self.addEventListener('install', () => { self.skipWaiting() })
self.addEventListener('activate', (event) => { event.waitUntil(self.clients.claim()) })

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
