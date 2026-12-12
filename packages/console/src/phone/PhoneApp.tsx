import type { FunctionComponent } from 'preact'
import { useEffect } from 'preact/hooks'
import { signal } from '@preact/signals'
import { ToastContainer } from '@forge-dev/ui'
import { paired, phoneFetch, phoneRoute, type PhoneRoute } from './phoneApi.js'
import { Pairing } from './Pairing.js'

// the history API drives the phone's two places, so the back button and a reload keep where you were
export const route = signal<PhoneRoute>(phoneRoute(location.pathname))

export function navigate(path: string, replace = false): void {
  if (path !== location.pathname) history[replace ? 'replaceState' : 'pushState'](null, '', path)
  route.value = phoneRoute(path)
}

export const PhoneApp: FunctionComponent = () => {
  useEffect(() => {
    const onPop = () => { route.value = phoneRoute(location.pathname) }
    window.addEventListener('popstate', onPop)
    // one request settles whether this phone is paired before anything else loads
    if (paired.value === null) void phoneFetch('/api/cw/session-states')
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const current = route.value
  return (
    <div class="ph-app">
      {paired.value === false ? <Pairing />
        : current.view === 'session' ? <div class="ph-view" />
        : <div class="ph-view" />}
      <ToastContainer />
    </div>
  )
}
