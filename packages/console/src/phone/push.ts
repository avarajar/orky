import { signal } from '@preact/signals'
import { showToast } from '@forge-dev/ui'
import { phoneFetch, phonePost } from './phoneApi.js'
import { pushState, type PushState } from './config.js'

export const phonePush = signal<PushState>('unsupported')

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
const standalone = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
const ios = () => /iPhone|iPad|iPod/.test(navigator.userAgent)

async function currentSubscription(): Promise<PushSubscription | null> {
  if (!supported()) return null
  const reg = await navigator.serviceWorker.getRegistration('/phone')
  return reg ? reg.pushManager.getSubscription() : null
}

export async function refreshPush(): Promise<void> {
  const sub = await currentSubscription().catch(() => null)
  phonePush.value = pushState({
    supported: supported(), standalone: standalone(), ios: ios(),
    permission: supported() ? Notification.permission : 'default', subscribed: !!sub,
  })
}

// the VAPID key arrives as base64url; PushManager wants the bytes
const keyBytes = (base64url: string): Uint8Array => {
  const b64 = base64url.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(base64url.length / 4) * 4, '=')
  return Uint8Array.from(atob(b64), c => c.charCodeAt(0))
}

export async function enablePush(): Promise<void> {
  if (phonePush.value === 'needs-install') { showToast('Add Orky to the Home Screen first, then turn notifications on there', 'info'); return }
  if (!supported()) return
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') { await refreshPush(); return }
  const key = await phoneFetch<{ key: string }>('/api/phone/push/key')
  if (!key.ok) { showToast('Could not reach Orky for notifications', 'error'); return }
  try {
    const reg = await navigator.serviceWorker.ready
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key.data.key) as BufferSource })
    const saved = await phonePost<{ ok: true }>('/api/phone/push/subscribe', sub.toJSON())
    if (saved.ok) showToast('Notifications on', 'success')
    else if (saved.kind === 'refused') showToast(`Notifications not saved: ${saved.error}`, 'error')
  } catch (err) {
    showToast(`Notifications could not start: ${err instanceof Error ? err.message : String(err)}`, 'error')
  }
  await refreshPush()
}
