import type { FunctionComponent } from 'preact'
import { useState } from 'preact/hooks'
import { reachable } from './phoneApi.js'
import { refreshPhone } from './store.js'

// every failed request lands here instead of a blank screen or a spinner
export const Unreachable: FunctionComponent = () => {
  const [busy, setBusy] = useState(false)
  if (reachable.value) return null
  const retry = async () => {
    setBusy(true)
    try { await refreshPhone() } finally { setBusy(false) }
  }
  return (
    <div class="ph-unreachable" role="alert">
      <span>Can't reach the Mac: it may be asleep, offline or off Tailscale.</span>
      <button type="button" class="ph-btn" disabled={busy} onClick={() => void retry()}>{busy ? 'Trying' : 'Retry'}</button>
    </div>
  )
}
