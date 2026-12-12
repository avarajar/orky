import type { FunctionComponent } from 'preact'
import { useEffect } from 'preact/hooks'
import { ToastContainer } from '@forge-dev/ui'
import { paired, phoneFetch } from './phoneApi.js'
import { followHistory, route } from './nav.js'
import { Pairing } from './Pairing.js'
import { NeedsList } from './NeedsList.js'
import { Unreachable } from './Unreachable.js'

export const PhoneApp: FunctionComponent = () => {
  useEffect(() => {
    // one request settles whether this phone is paired before anything else loads
    if (paired.value === null) void phoneFetch('/api/cw/session-states')
    return followHistory()
  }, [])

  const current = route.value
  return (
    <div class="ph-app">
      <Unreachable />
      {paired.value === false ? <Pairing />
        : current.view === 'session' ? <div class="ph-view" />
        : <NeedsList />}
      <ToastContainer />
    </div>
  )
}
