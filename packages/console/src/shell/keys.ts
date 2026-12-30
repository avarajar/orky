import { NO_PROJECT, sessionOf } from '../state/live.js'
import { caretAtEdge, isTypingTarget } from '../config/lane.js'
import { toggleTheme } from '../shell.js'
import {
  back, dialog, dropTab, focusComposer, focusKey, go, goBack, HOME, jumpNext, nthTab, openId, paneOf, route, setPane, showPane, sideOpen, stepTab, toggleSide, toProject,
} from '../state/nav.js'

// Every shortcut of the shell. Pages add their own on top of these.

const typing = (t: EventTarget | null) => isTypingTarget(t)
// a field you are writing in keeps the arrows while its caret can still move; a draft you only passed by does not
function keepsArrow(t: EventTarget | null, by: 1 | -1): boolean {
  if (!typing(t) || inTerminal(t)) return false
  if (!(t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement)) return true
  if (t.value === '' || t.dataset.arrived !== undefined) return false
  return t.selectionStart === null || t.selectionEnd === null || !caretAtEdge(t.value, t.selectionStart, t.selectionEnd, by)
}
const inTerminal = (t: EventTarget | null) => t instanceof Element && Boolean(t.closest('.xterm'))
const modal = () => dialog.value !== null || document.querySelector('[aria-modal="true"], dialog[open]') !== null

/* key hints stay out of the way until you hold Option, Command or Control */
let holding: ReturnType<typeof setTimeout> | undefined
function hold(on: boolean): void {
  clearTimeout(holding)
  if (on) holding = setTimeout(() => document.body.classList.add('o-keys'), 250)
  else document.body.classList.remove('o-keys')
}

// Option types other letters on a Mac, so with it the physical key counts
const CODES: Record<string, string> = { Slash: '/', BracketLeft: '[', Backslash: '\\', Space: ' ' }
const keyOf = (e: KeyboardEvent) => (e.altKey ? CODES[e.code] ?? e.code.replace(/^(Key|Digit)/, '') : e.key).toLowerCase()

const take = (e: KeyboardEvent, run: () => void) => {
  e.preventDefault()
  hold(false)
  run()
}

// from anywhere, also while a terminal or a field has the keys
function anywhere(e: KeyboardEvent): void {
  if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return
  const key = e.key.toLowerCase()
  const id = openId.value
  let run: (() => void) | undefined
  const digit = /^Digit([1-9])$/.exec(e.code)
  if (key === 'k' && (e.metaKey || !inTerminal(e.target))) run = () => { dialog.value = dialog.value?.type === 'palette' ? null : { type: 'palette' } }
  else if (modal()) return
  else if (digit) { if (nthTab(Number(digit[1]))) run = () => {} }
  else if (key === 'arrowright' || key === 'arrowleft') {
    const by = key === 'arrowright' ? 1 : -1
    if (!keepsArrow(e.target, by)) run = () => stepTab(by)
  }
  else if (key === 'w') { if (id && !(e.ctrlKey && inTerminal(e.target))) run = () => dropTab(id) }
  else if (key === 'l') { if (id && !(e.ctrlKey && inTerminal(e.target))) run = () => go(HOME) }
  else if (key === 'j') { if (!(e.ctrlKey && inTerminal(e.target))) run = toggleTheme }
  if (!run) return
  e.stopImmediatePropagation()
  take(e, run)
}

/* a second press of 1 must not answer the next question by accident */
const GUARD_MS = 900
let answeredAt = 0
let askShown = ''
let askShownAt = 0
export function noteAsk(signature: string): void {
  if (signature === askShown) return
  askShown = signature
  askShownAt = Date.now()
}

function answerBy(n: string): HTMLElement | null {
  if (Date.now() - answeredAt < GUARD_MS || Date.now() - askShownAt < GUARD_MS) return null
  const where = ['.o-start .o-card', '.o-centre .o-ask', '.o-pane'].map(q => document.querySelector(q)).find(Boolean)
  return where?.querySelector<HTMLElement>(`[data-n="${n}"]:not(:disabled)`) ?? null
}

function stepRow(by: 1 | -1): void {
  const root = route.value.v === 'home' || route.value.v === 'sessions' ? '.o-stage' : '.o-side'
  const rows = [...document.querySelectorAll<HTMLElement>(`${root} [data-row]`)]
  if (!rows.length) return
  let i = rows.indexOf(document.activeElement as HTMLElement)
  if (i < 0) i = rows.findIndex(x => x.classList.contains('o-on'))
  if (i < 0) i = by > 0 ? -1 : rows.length
  rows[Math.max(0, Math.min(rows.length - 1, i + by))].focus()
}

function escape(e: KeyboardEvent): void {
  const id = openId.value
  if (typing(e.target)) { (e.target as HTMLElement).blur(); return }
  if (sideOpen.value) { sideOpen.value = false; return }
  if (id && paneOf(id).full) { setPane(id, { full: false }); return }
  if (id && paneOf(id).open && innerWidth <= 1240) { setPane(id, { open: false }); return }
  if (back.value) { goBack(); return }
  const s = id ? sessionOf(id) : undefined
  if (s) go(toProject(s.project))
  else if (route.value.v !== 'home') go(HOME)
}

function plain(e: KeyboardEvent): void {
  if (inTerminal(e.target)) return
  if (e.key === 'Alt' || e.key === 'Meta' || e.key === 'Control') { if (!e.repeat && !typing(e.target)) hold(true); return }
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || modal()) return
  if (e.key === 'Escape') return escape(e)
  // Option types characters too: @ is Option+2 on some keyboards
  if (typing(e.target)) return
  const key = keyOf(e)
  const r = route.value
  const id = openId.value
  const project = id ? sessionOf(id)?.project : r.v === 'project' ? r.id : undefined

  if (key === ' ') {
    // Space still presses a control reached with the keyboard
    const control = e.target instanceof Element ? e.target.closest('button, input, a, label, summary') : null
    if (control?.matches(':focus-visible')) return
    return take(e, () => { if (!e.repeat) jumpNext() })
  }
  if (/^[1-3]$/.test(key)) {
    const button = e.repeat ? null : answerBy(key)
    if (button) take(e, () => { answeredAt = Date.now(); button.click() })
    return
  }
  const always: Record<string, () => void> = {
    j: () => stepRow(1), k: () => stepRow(-1), '0': () => go(HOME), '[': toggleSide,
    '/': () => (r.v === 'sessions' ? focusKey('q') : (dialog.value = { type: 'palette' })),
    m: () => { dialog.value = { type: 'menu' } }, p: () => { dialog.value = { type: 'add-project' } },
    n: () => (project && project !== NO_PROJECT && r.v !== 'home' ? go(toProject(project), { then: focusComposer }) : go(HOME, { then: focusComposer })),
  }
  const inside: Record<string, () => void> = id ? {
    b: () => go(toProject(project!)), w: () => dropTab(id),
    d: () => showPane(id, 'changes'), t: () => showPane(id, 'terminal'), u: () => showPane(id, 'updates'), i: () => showPane(id, 'about'),
    '\\': () => setPane(id, { open: !paneOf(id).open, full: false }), f: () => { if (paneOf(id).open) setPane(id, { full: !paneOf(id).full }) },
    r: () => focusKey('reply'),
  } : {}
  const run = inside[key] ?? always[key]
  if (run) take(e, run)
}

export function watchKeys(): () => void {
  const up = (e: KeyboardEvent) => { if (['Alt', 'Meta', 'Control'].includes(e.key)) hold(false) }
  const off = () => hold(false)
  addEventListener('keydown', anywhere, true)
  addEventListener('keydown', plain)
  addEventListener('keyup', up)
  addEventListener('blur', off)
  return () => {
    removeEventListener('keydown', anywhere, true)
    removeEventListener('keydown', plain)
    removeEventListener('keyup', up)
    removeEventListener('blur', off)
  }
}
