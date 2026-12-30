import { useEffect, useRef, useState } from 'preact/hooks'
import type { PanelClient } from '@forge-dev/sdk'
import { canHide, keyCommand, moveFor, needsProject, projectsFor, triageCounts, triageDeck, triageNext, triageProgress, triageSummary, type Command, type Decision, type Decisions, type Entry, type InboxGroup, type ProjectList } from './ops'
import { Btn, ghostStyle, primaryStyle, ProjectPicker, soft, useReadingStyles, type Acting } from './rows'
import { entryApi, EntryBody, typingIn } from './inbox'

interface Props {
  forge: PanelClient
  groups: InboxGroup[]
  done: Decisions
  decide: (id: string, d: Decision) => void
  reset: () => void
  projects: ProjectList
  acting: Acting
  onClose: () => void
}

const keyTile = (key: string, label: string, disabled: boolean, onClick: () => void, primary = false) => (
  <button type="button" disabled={disabled} onClick={onClick} style={{ font: 'inherit', textAlign: 'center', padding: '9px 6px', borderRadius: '12px', border: 0, background: primary && !disabled ? 'var(--btn-b)' : 'var(--fill)', color: primary && !disabled ? '#fff' : 'var(--ink-2)', fontSize: '12px', cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.5 : 1 }}>
    <b style={{ display: 'block', fontSize: '13px', color: primary && !disabled ? '#fff' : 'var(--ink)', marginBottom: '2px' }}>{key}</b>
    {label}
  </button>
)

// a focused pass over what needs you: one card at a time, each decided with a key
export function Triage({ forge, groups, done, decide, reset, projects, acting, onClose }: Props) {
  useReadingStyles()
  const [withTodo, setWithTodo] = useState(false)
  const [skipTodo, setSkipTodo] = useState(false)
  const [picks, setPicks] = useState<Record<string, string>>({})
  const deck = triageDeck(groups, withTodo)
  const current = triageNext(deck, done)
  const { sorted, total } = triageProgress(deck, done)
  const counts = triageCounts(groups, done)
  const todoLeft = counts.find(c => c.id === 'todo')?.left ?? 0
  const api = entryApi(acting, forge)
  const project = current ? picks[current.item.id] ?? current.item.project ?? '' : ''
  const move = current ? moveFor(current, project) : null
  const summary = triageSummary(done)
  const finished = !current && (withTodo || skipTodo || todoLeft === 0)
  const dialog = useRef<HTMLDivElement>(null)

  // one decision at a time: the next card waits for the action in flight
  const flying = useRef(false)
  const take = async (e: Entry, what: 'start' | 'hide') => {
    if (acting.busy || flying.current) return
    flying.current = true
    try {
      const ok = what === 'start' ? await api.primary(e, picks[e.item.id] ?? e.item.project ?? '') : await api.hide(e)
      if (ok) decide(e.item.id, what === 'start' ? 'started' : 'hidden')
    } finally {
      flying.current = false
    }
  }

  const latest = useRef<(c: Command) => void>(() => {})
  latest.current = c => {
    if (c === 'close') return onClose()
    if (!current || acting.busy || flying.current) return
    if (c === 'start' && move?.ready) void take(current, 'start')
    else if (c === 'open') api.open(current)
    else if (c === 'later') decide(current.item.id, 'later')
    else if (c === 'hide' && canHide(current)) void take(current, 'hide')
  }
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const c = keyCommand(ev, 'triage', typingIn(ev.target))
      if (!c) return
      // a held key decides once
      if (ev.repeat) return
      ev.preventDefault()
      latest.current(c)
    }
    // Tab stays inside the overlay
    const trap = (ev: KeyboardEvent) => {
      if (ev.key !== 'Tab' || !dialog.current) return
      const items = Array.from(dialog.current.querySelectorAll<HTMLElement>('button:not([disabled]), select, a[href]'))
      if (!items.length) return ev.preventDefault()
      const first = items[0]
      const last = items[items.length - 1]
      const at = document.activeElement
      if (ev.shiftKey && (at === first || at === dialog.current)) { ev.preventDefault(); last.focus() }
      else if (!ev.shiftKey && at === last) { ev.preventDefault(); first.focus() }
      else if (!dialog.current.contains(at)) { ev.preventDefault(); first.focus() }
    }
    // focus goes back to where it was when the overlay closes
    const before = document.activeElement as HTMLElement | null
    window.addEventListener('keydown', onKey)
    window.addEventListener('keydown', trap)
    dialog.current?.focus()
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keydown', trap)
      before?.focus?.()
    }
  }, [])

  const pct = total ? Math.round((sorted / total) * 100) : 0
  return (
    <div role="dialog" aria-modal="true" aria-label="Start the day" ref={dialog} tabIndex={-1} style={{ position: 'fixed', inset: 0, zIndex: 80, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'color-mix(in srgb, var(--bg, #000) 82%, transparent)', backdropFilter: 'blur(6px)', outline: 'none' }}>
      <div style={{ width: 'min(1008px, 100%)', maxHeight: '100%', overflowY: 'auto', padding: '24px 24px 48px', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 240px', gap: '18px', alignItems: 'start' }} class="today-triage">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '12px', color: 'var(--ink-2)' }}>
            <b style={{ color: 'var(--ink)', fontSize: '13px' }}>Start the day</b>
            <span>{sorted} of {total} sorted</span>
            <button type="button" onClick={onClose} style={{ marginLeft: 'auto', font: 'inherit', fontSize: '12px', padding: '4px 11px', borderRadius: '99px', border: 0, background: 'var(--fill)', color: 'var(--ink-2)', cursor: 'pointer' }}>Close · Esc</button>
          </div>
          <div role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={sorted} style={{ height: '6px', borderRadius: '4px', background: soft('--ink', 8), overflow: 'hidden' }}>
            <i style={{ display: 'block', height: '100%', width: `${pct}%`, background: 'var(--on)', transition: 'width .3s var(--ease)' }} />
          </div>

          {current ? (
            <div key={current.item.id} class="today-slide" style={{ padding: '20px 22px', borderRadius: '22px', background: 'var(--glass-solid)', boxShadow: 'var(--sh-float)', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <EntryBody e={current} big />
              {needsProject(current) && <div><ProjectPicker projects={projectsFor(projects, current.item.account)} value={project} onChange={v => setPicks({ ...picks, [current.item.id]: v })} /></div>}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '8px' }}>
                {keyTile('S', move?.label ?? 'Start', acting.busy || !move?.ready, () => void take(current, 'start'), true)}
                {keyTile('O', 'Open link', acting.busy, () => api.open(current))}
                {keyTile('L', 'Later', acting.busy, () => decide(current.item.id, 'later'))}
                {keyTile('H', 'Hide', acting.busy || !canHide(current), () => void take(current, 'hide'))}
              </div>
            </div>
          ) : finished ? (
            <div class="today-slide" style={{ padding: '26px 22px', borderRadius: '22px', background: 'var(--glass-solid)', boxShadow: 'var(--sh-float)', display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <h3 style={{ margin: 0, fontSize: '20px', fontWeight: 600 }}>All sorted: {summary.started} started, {summary.hidden} hidden, {summary.later} for later</h3>
              <div style={{ display: 'flex', gap: '8px' }}>
                <Btn label="Close" style={primaryStyle} onClick={onClose} />
                {summary.later > 0 && <Btn label="Start over" style={ghostStyle} onClick={reset} />}
              </div>
            </div>
          ) : (
            <div class="today-slide" style={{ padding: '26px 22px', borderRadius: '22px', background: 'var(--glass-solid)', boxShadow: 'var(--sh-float)', display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 600 }}>Needs you and In progress are sorted</h3>
              <div style={{ fontSize: '13px', color: 'var(--ink-2)' }}>Continue with To do ({todoLeft})?</div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <Btn label="Continue" style={primaryStyle} onClick={() => setWithTodo(true)} />
                <Btn label="Finish" style={ghostStyle} onClick={() => setSkipTodo(true)} />
              </div>
            </div>
          )}
        </div>

        <div style={{ padding: '14px', borderRadius: '16px', background: 'var(--raise)', boxShadow: 'var(--sh-back)', display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', color: 'var(--ink-2)' }}>
          <div style={{ marginBottom: '8px', fontSize: '26px', fontWeight: 600, letterSpacing: '-.018em', color: 'var(--ink)', fontVariantNumeric: 'tabular-nums' }}>{pct}% <span style={{ fontSize: '13px', fontWeight: 400, letterSpacing: 0, color: 'var(--ink-3)' }}>sorted</span></div>
          {counts.map(c => <div key={c.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0' }}><span>{c.title}</span><b style={{ color: 'var(--ink)' }}>{c.left}</b></div>)}
        </div>
      </div>
    </div>
  )
}
