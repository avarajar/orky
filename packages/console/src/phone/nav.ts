import { signal } from '@preact/signals'
import { phoneRoute, type PhoneRoute } from './phoneApi.js'

// the history API drives the phone's places, so the back button and a reload keep where you were
export const route = signal<PhoneRoute>(phoneRoute(location.pathname))

export function navigate(path: string, replace = false): void {
  if (path !== location.pathname) history[replace ? 'replaceState' : 'pushState']({ inApp: !replace }, '', path)
  route.value = phoneRoute(path)
}

// back to the list: through history when the list is what came before, else straight to it (opened from a link or a notification)
export function goBack(): void {
  if ((history.state as { inApp?: boolean } | null)?.inApp) history.back()
  else navigate('/phone', true)
}

export const followHistory = (): (() => void) => {
  const onPop = () => { route.value = phoneRoute(location.pathname) }
  window.addEventListener('popstate', onPop)
  return () => window.removeEventListener('popstate', onPop)
}
