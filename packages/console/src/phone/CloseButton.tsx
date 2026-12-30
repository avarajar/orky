import type { FunctionComponent } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { Icon } from '../shell/Icon.js'
import { closeSession } from './store.js'

// a stray tap must not stop a session: the first tap asks, the second closes
const ARMED_MS = 3000

// row: as the last row of the session's menu
export const CloseButton: FunctionComponent<{ project: string; sessionDir: string | undefined; row?: boolean; onClosed?: () => void }> = ({ project, sessionDir, row, onClosed }) => {
  const [armed, setArmed] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!armed) return
    const timer = setTimeout(() => setArmed(false), ARMED_MS)
    return () => clearTimeout(timer)
  }, [armed])
  if (!sessionDir) return null
  const tap = async () => {
    if (!armed) { setArmed(true); return }
    setBusy(true)
    try { if (await closeSession(project, sessionDir)) onClosed?.() } finally { setBusy(false); setArmed(false) }
  }
  const words = busy ? 'Closing' : armed ? 'Tap again to close' : 'Close'
  if (!row) {
    return <button type="button" class={armed ? 'ph-txt bad' : 'ph-txt'} disabled={busy} aria-label={armed ? words : 'Close the session'} onClick={() => void tap()}>{words}</button>
  }
  return (
    <button type="button" class={armed ? 'ph-row bad armed' : 'ph-row bad'} disabled={busy} onClick={() => void tap()}>
      <span class="ph-row-i"><Icon name="x" /></span>
      <span class="ph-row-t"><b>{words === 'Close' ? 'Close the session' : words}</b><small>Stops its terminal. Resume brings it back</small></span>
    </button>
  )
}
