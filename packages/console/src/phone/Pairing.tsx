import type { FunctionComponent } from 'preact'
import { useRef, useState } from 'preact/hooks'
import { pairMessage, phonePost } from './phoneApi.js'

const LENGTH = 6

// the second way in: the installed web app may not share Safari's cookie, so it takes the 6 digits the Mac shows
export const Pairing: FunctionComponent = () => {
  const [digits, setDigits] = useState<string[]>(() => Array(LENGTH).fill(''))
  const [error, setError] = useState(() => pairMessage(location.search))
  const [busy, setBusy] = useState(false)
  const inputs = useRef<Array<HTMLInputElement | null>>([])

  const submit = async (code: string) => {
    setBusy(true)
    setError('')
    const res = await phonePost<{ ok: true }>('/pair', { code })
    if (res.ok) {
      // drop a ?pair= left by a refused scan
      location.replace('/phone')
      return
    }
    setBusy(false)
    setDigits(Array(LENGTH).fill(''))
    inputs.current[0]?.focus()
    setError(res.kind === 'unreachable' ? "Can't reach the Mac: it may be asleep, offline or off Tailscale." : res.error ?? 'That code did not work. Ask the Mac for a new one.')
  }

  // typing, or pasting the whole code into any box, fills from that box on
  const fill = (at: number, typed: string) => {
    const incoming = typed.replace(/\D/g, '')
    const next = [...digits]
    if (!incoming) next[at] = ''
    for (let i = 0; i < incoming.length && at + i < LENGTH; i++) next[at + i] = incoming[i]
    setDigits(next)
    const filled = next.findIndex(d => !d)
    if (filled === -1) {
      inputs.current[LENGTH - 1]?.blur()
      void submit(next.join(''))
    } else if (incoming) {
      inputs.current[Math.min(at + incoming.length, LENGTH - 1)]?.focus()
    }
  }

  const onKey = (at: number, e: KeyboardEvent) => {
    if (e.key === 'Backspace' && !digits[at] && at > 0) {
      e.preventDefault()
      const next = [...digits]
      next[at - 1] = ''
      setDigits(next)
      inputs.current[at - 1]?.focus()
    }
  }

  return (
    <div class="ph-pair">
      <div class="ph-aurora" />
      <h1 style={{ position: 'relative' }}>Pair this phone</h1>
      <p style={{ position: 'relative' }}>On the Mac, open Orky › Phone › Pair a phone, then type the 6 digits it shows.</p>
      <div class="ph-digits" role="group" aria-label="Pairing code">
        {digits.map((d, i) => (
          <input
            key={i}
            ref={el => { inputs.current[i] = el }}
            class="ph-digit"
            value={d}
            inputMode="numeric"
            autoComplete={i === 0 ? 'one-time-code' : 'off'}
            pattern="[0-9]*"
            aria-label={`Digit ${i + 1}`}
            disabled={busy}
            autoFocus={i === 0}
            onInput={e => {
              const el = e.currentTarget as HTMLInputElement
              // a box that held a digit gets the new one after it
              const typed = d && el.value.length > 1 ? el.value.slice(1) : el.value
              el.value = d
              fill(i, typed)
            }}
            onKeyDown={e => onKey(i, e)}
          />
        ))}
      </div>
      <div class="ph-error" role="alert">{busy ? '' : error}</div>
      <p class="ph-hint">Each code works once, for 5 minutes. Pair inside the installed app if you want notifications.</p>
    </div>
  )
}
