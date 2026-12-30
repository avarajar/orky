import { effect, signal, type Signal } from '@preact/signals'
import { render, type FunctionComponent } from 'preact'
import { useLayoutEffect, useRef } from 'preact/hooks'
import { ForgeTerminal } from '@forge-dev/ui'
import { theme } from '../shell.js'
import { pathOf, ready, sessionOf } from '../state/live.js'

// Each terminal has its own element, parked while hidden, so changing pane or session never closes or duplicates it.

// shell: a login shell in the session's folder; agent: the agent's own screen
export type TermKind = 'shell' | 'agent'
export type TermState = 'connecting' | 'open' | 'over'

interface Term {
  id: string
  kind: TermKind
  host: HTMLElement
  state: Signal<TermState>
  // a new number connects again
  turn: Signal<number>
  shown: Signal<boolean>
  paste: { current: ((text: string) => void) | null }
  scrollTop: number
  // the agent was seen running, so its end is known
  ran: boolean
}

const terms = signal<ReadonlyMap<string, Term>>(new Map())
const keyOf = (id: string, kind: TermKind) => `${kind} ${id}`
export const termOf = (id: string, kind: TermKind): Term | undefined => terms.value.get(keyOf(id, kind))

const Screen: FunctionComponent<{ t: Term }> = ({ t }) => {
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws'
  return (
    <ForgeTerminal
      wsUrl={`${scheme}://${location.host}/ws/${t.kind === 'shell' ? 'shell' : 'terminal'}/${pathOf(t.id)}?k=${t.turn.value}`}
      theme={theme.value}
      focused={t.shown.value}
      pasteRef={t.paste}
      onExit={() => { t.state.value = 'over' }}
      onGiveUp={() => { t.state.value = 'over' }}
      onConnectionChange={(on) => { if (t.state.value !== 'over') t.state.value = on ? 'open' : 'connecting' }}
    />
  )
}

let parking: HTMLElement | null = null
function park(t: Term): void {
  if (!parking) {
    parking = document.createElement('div')
    parking.className = 'o-parked'
    parking.setAttribute('aria-hidden', 'true')
    document.body.append(parking)
  }
  // it keeps its size, so its program is not told of a new one
  t.host.style.width = `${t.host.offsetWidth || 640}px`
  t.host.style.height = `${t.host.offsetHeight || 400}px`
  parking.append(t.host)
}

function openTerm(id: string, kind: TermKind): Term {
  const old = termOf(id, kind)
  if (old) return old
  const host = document.createElement('div')
  host.className = 'o-xt'
  const t: Term = { id, kind, host, state: signal<TermState>('connecting'), turn: signal(0), shown: signal(false), paste: { current: null }, scrollTop: 0, ran: false }
  render(<Screen t={t} />, host)
  terms.value = new Map([...terms.value, [keyOf(id, kind), t]])
  return t
}

export function closeTerm(id: string, kind: TermKind): void {
  const t = termOf(id, kind)
  if (!t) return
  render(null, t.host)
  t.host.remove()
  const rest = new Map(terms.value)
  rest.delete(keyOf(id, kind))
  terms.value = rest
}

export function reconnect(id: string, kind: TermKind): void {
  const t = termOf(id, kind)
  if (!t) return
  t.state.value = 'connecting'
  t.turn.value += 1
}

export const pasteInto = (id: string, kind: TermKind, text: string): void => { termOf(id, kind)?.paste.current?.(text) }

// a session that is gone or closed takes its terminals with it, and one started again elsewhere is connected again
effect(() => {
  if (!ready.value) return
  for (const t of terms.value.values()) {
    const s = sessionOf(t.id)
    if (!s || s.archived) { queueMicrotask(() => closeTerm(t.id, t.kind)); continue }
    if (t.kind !== 'agent') continue
    const over = t.state.peek() === 'over'
    if (s.live && !t.ran && over) queueMicrotask(() => reconnect(t.id, t.kind))
    // stopped from somewhere else: its socket stays open with nothing behind it
    if (!s.live && t.ran && !over) queueMicrotask(() => { t.state.value = 'over' })
    t.ran = s.live
  }
})

const viewport = (t: Term) => t.host.querySelector('.xterm-viewport')

export const TermBox: FunctionComponent<{ id: string; kind: TermKind; label: string }> = ({ id, kind, label }) => {
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const t = openTerm(id, kind)
    t.host.style.width = t.host.style.height = '100%'
    box.current!.append(t.host)
    const view = viewport(t)
    if (view) view.scrollTop = t.scrollTop
    // it never takes the keys from a reply being written
    t.shown.value = (document.activeElement as HTMLElement | null)?.dataset.k !== 'reply'
    return () => {
      t.scrollTop = viewport(t)?.scrollTop ?? 0
      t.shown.value = false
      if (terms.peek().has(keyOf(id, kind))) park(t)
    }
  }, [id, kind])
  return <div class="o-tscreen" ref={box} role="group" aria-label={label} />
}
