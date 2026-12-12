import type { FunctionComponent } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { closeSession } from './store.js'

// a stray tap must not stop a session: the first tap asks, the second closes
const ARMED_MS = 3000

export const CloseButton: FunctionComponent<{ project: string; sessionDir: string | undefined; class?: string; onClosed?: () => void }> = (props) => {
  const { project, sessionDir, onClosed } = props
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
  const base = props.class ?? 'ph-btn ghost'
  return (
    <button class={armed ? `${base} armed` : base} style={props.class ? undefined : { flex: '.6' }} disabled={busy}
      aria-label={armed ? 'Tap again to close' : 'Close the session'} onClick={() => void tap()}>
      {busy ? '…' : armed ? 'Sure?' : 'Close'}
    </button>
  )
}
