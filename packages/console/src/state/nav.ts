import { fullTitle } from '../config/words.js'
import { computed, effect, signal, untracked } from '@preact/signals'
import { showToast } from '@forge-dev/ui'
import { isTypingTarget } from '../config/lane.js'
import { dropExtra, NO_PROJECT, projectOfId, readClosely, ready, sessionOf, sessions, waiting, waits, type SessionView } from './live.js'
import { hashOf, parseRoute, type Route } from '../config/routes.js'
import { kept } from './storage.js'
import type { IconName } from '../shell/Icon.js'

// Where you are: the address holds it, so back, forward and a reload work.

export { hashOf, type Route }

export const HOME: Route = { v: 'home' }
export const toSession = (id: string): Route => ({ v: 'session', id })
export const toProject = (id: string): Route => ({ v: 'project', id })
export const toPage = (id: string): Route => ({ v: 'page', id })

const asked = signal<Route>(HOME)
// a link to something that is gone opens Home
export const route = computed<Route>(() => {
  const r = asked.value
  if (!ready.value) return HOME
  if (r.v === 'session' && !sessionOf(r.id)) return HOME
  if (r.v === 'project' && !projectOfId(r.id)) return HOME
  return r
})
export const openId = computed(() => (route.value.v === 'session' ? route.value.id : null))

// the project you were last in, for pages that look at one
export const lastProject = signal<string | null>(null)

const calm = matchMedia('(prefers-reduced-motion: reduce)')
// a change of plane drawn as one movement: the card you opened is the page you arrive at
export function glide(run: () => void): void {
  const doc = document as Document & { startViewTransition?: (run: () => Promise<void>) => { ready: Promise<void>; finished: Promise<void>; updateCallbackDone: Promise<void> } }
  if (!doc.startViewTransition || calm.matches || document.hidden) return run()
  const t = doc.startViewTransition(async () => { run(); await new Promise(resolve => setTimeout(resolve)) })
  for (const p of [t.ready, t.finished, t.updateCallbackDone]) p.catch(() => {})
}

export const sideOpen = signal(false)
export const dialog = signal<Dialog | null>(null)

export type SetupPart = 'base' | 'move' | 'remove'
export interface MenuItem { icon: IconName; label: string; run: () => void; danger?: boolean }
export type Dialog =
  | { type: 'palette'; scope?: 'sessions' }
  | { type: 'menu' }
  | { type: 'limits' }
  | { type: 'actions'; label: string; items: Array<MenuItem | 'line'>; x: number; y: number }
  | { type: 'setup'; project: string; part?: SetupPart }
  | { type: 'instructions'; kind: 'account' | 'project'; name: string }
  | { type: 'done'; id: string }
  | { type: 'agent'; id: string; agent: string }
  | { type: 'add-project' }
  | { type: 'look'; project: string; material: string }

export interface GoOptions { move?: boolean; then?: () => void }

export function go(to: Route, { move, then }: GoOptions = {}): void {
  const run = () => {
    back.value = null
    show(to)
  }
  if (move) glide(run)
  else run()
  if (then) setTimeout(then)
}

function show(to: Route): void {
  asked.value = to
  dialog.value = null
  sideOpen.value = false
  if (to.v === 'session') openTab(to.id)
  const hash = hashOf(to)
  if (location.hash !== hash) location.hash = hash
}

export function startNav(): void {
  asked.value = parseRoute(location.hash)
  if (asked.value.v === 'session') openTab(asked.value.id)
  addEventListener('hashchange', () => {
    if (location.hash !== hashOf(asked.value)) { back.value = null; show(parseRoute(location.hash)) }
  })
  // only a change of session starts it: what it reads changes with every answer
  effect(() => { const id = openId.value; untracked(() => readClosely(id)) })
  effect(() => {
    const r = route.value
    const at = r.v === 'project' ? r.id : r.v === 'session' ? sessionOf(r.id)?.project : undefined
    if (at && at !== NO_PROJECT) lastProject.value = at
  })
}

export const focusKey = (key: string): void => document.querySelector<HTMLElement>(`[data-k="${CSS.escape(key)}"]`)?.focus()
export const focusComposer = (): void => focusKey('composer')

/* ── The bar: the sessions you have open, in the order you opened them ── */

const tabIds = signal<string[]>(kept.get('tabs', []))
const keepTabs = (ids: string[]) => { tabIds.value = ids; kept.set('tabs', ids) }
export const tabs = computed(() => tabIds.value.map(sessionOf).filter((s): s is SessionView => Boolean(s && (!s.archived || s.id === openId.value))))
// waiting sessions that are not on the bar
export const strays = computed(() => waiting.value.filter(s => !tabIds.value.includes(s.id)))

function openTab(id: string): void {
  if (tabIds.value.includes(id)) return
  keepTabs([...tabIds.value.filter((x) => { const s = sessionOf(x); return !sessions.value.length || Boolean(s && !s.archived) }), id])
}

// taking a session off the bar never stops it
export function dropTab(id: string, quiet = false): void {
  const list = tabs.value
  const i = list.findIndex(s => s.id === id)
  if (i < 0) return
  const was = tabIds.value
  const here = openId.value === id
  const next = list[i + 1] ?? list[i - 1]
  const login = list[i].kind === 'login'
  keepTabs(was.filter(x => x !== id))
  if (here) go(next ? toSession(next.id) : HOME)
  if (login) dropExtra(id)
  if (quiet || login) return
  showToast('Off the bar. The session goes on', 'info', { label: 'Undo', run: () => { keepTabs(was); if (here) go(toSession(id)) } })
}

export function stepTab(by: 1 | -1): void {
  // the whole bar: the open ones, then the ones that wait; with no other there, whatever runs
  const bar = [...tabs.value, ...strays.value]
  const others = (list: SessionView[]) => list.some(s => s.id !== openId.value)
  const list = others(bar) ? bar : [...bar, ...sessions.value.filter(s => s.live && !s.archived && !bar.includes(s))]
  if (!others(list)) { showToast('No other session is open'); return }
  const i = list.findIndex(s => s.id === openId.value)
  go(toSession(list[i < 0 ? (by > 0 ? 0 : list.length - 1) : (i + by + list.length) % list.length].id))
}

export function nthTab(n: number): boolean {
  const s = tabs.value[n - 1]
  if (s && s.id !== openId.value) go(toSession(s.id))
  return Boolean(s)
}

/* ── Jumping to what waits, and back to what you were doing ── */

interface Place { route: Route; name: string; scroll: Array<[string, number]>; field: { key: string; from: number; to: number } | null }
export const back = signal<Place | null>(null)

let lastField: { key: string; at: string; from: number; to: number } | null = null
addEventListener('focusout', (e) => {
  const t = e.target
  if (!(t instanceof HTMLTextAreaElement || t instanceof HTMLInputElement) || !isTypingTarget(t) || !t.dataset.k || !t.value) return
  lastField = { key: t.dataset.k, at: hashOf(route.value), from: t.selectionStart ?? 0, to: t.selectionEnd ?? 0 }
}, true)

export function placeName(r: Route): string {
  if (r.v === 'home') return 'Home'
  if (r.v === 'sessions') return 'All sessions'
  if (r.v === 'project') return projectOfId(r.id)?.title ?? r.id
  if (r.v === 'session') {
    const s = sessionOf(r.id)
    return s ? fullTitle(s) : 'Session'
  }
  return r.id
}

export function jump(id: string): void {
  const from = route.value
  const target = toSession(id)
  const old = back.value
  if (old && hashOf(old.route) === hashOf(target)) return goBack()
  const field = lastField?.at === hashOf(from) ? lastField : null
  const place = old ?? {
    route: from, name: placeName(from), field,
    scroll: [...document.querySelectorAll<HTMLElement>('.o-stage [data-scroll]')].map((e): [string, number] => [e.dataset.scroll!, e.scrollTop]),
  }
  const run = () => { show(target); back.value = place }
  if (from.v === 'home') glide(run)
  else run()
}

export function jumpNext(): void {
  const list = waiting.value
  const i = list.findIndex(s => s.id === openId.value)
  const next = list[(i + 1) % (list.length || 1)]
  if (next && next.id !== openId.value) jump(next.id)
  else showToast('Nothing else waits on you')
}

export function goBack(): void {
  const to = back.value
  if (!to) return
  back.value = null
  show(to.route)
  setTimeout(() => {
    for (const [key, y] of to.scroll) {
      const e = document.querySelector(`[data-scroll="${CSS.escape(key)}"]`)
      if (e) e.scrollTop = y
    }
    const field = to.field && document.querySelector<HTMLTextAreaElement>(`[data-k="${CSS.escape(to.field.key)}"]`)
    if (!field) return
    field.focus({ preventScroll: true })
    try { field.setSelectionRange(to.field!.from, to.field!.to) } catch { /* not a text field */ }
  })
}

export const othersWait = computed(() => waiting.value.some(s => s.id !== openId.value && waits(s)))

/* ── The session page's side pane, kept for each session ── */

// agent: its own screen, for what the page cannot answer
export type PaneName = 'updates' | 'changes' | 'terminal' | 'about' | 'agent'
interface PaneState { name: PaneName | null; open: boolean; full: boolean }
const narrow = matchMedia('(max-width: 1240px)')
const panes = signal<Record<string, PaneState>>({})
export const paneOf = (id: string): PaneState => panes.value[id] ?? { name: null, open: !narrow.matches, full: false }
export const setPane = (id: string, change: Partial<PaneState>): void => { panes.value = { ...panes.value, [id]: { ...paneOf(id), ...change } } }
// the same key or tab again closes it
export function showPane(id: string, name: PaneName): void {
  const now = paneOf(id)
  setPane(id, now.open && now.name === name ? { open: false, full: false } : { name, open: true })
}

/* ── The sidebar folded to its icons ── */

export const small = signal(matchMedia('(max-width: 760px)').matches)
matchMedia('(max-width: 760px)').addEventListener('change', (e) => { small.value = e.matches })
const tight = signal(matchMedia('(min-width: 900px) and (max-width: 1240px)').matches)
matchMedia('(min-width: 900px) and (max-width: 1240px)').addEventListener('change', (e) => { tight.value = e.matches })
const slimPicked = signal(kept.get('slim', false))
// on a tight window an open pane and the conversation both need the room
const folded = computed(() => tight.value && openId.value !== null && paneOf(openId.value).open)
export const slim = computed(() => !small.value && (slimPicked.value || folded.value))

export function toggleSide(): void {
  if (small.value) { sideOpen.value = !sideOpen.value; return }
  if (folded.value) {
    setPane(openId.value!, { open: false })
    slimPicked.value = false
  } else slimPicked.value = !slimPicked.value
  kept.set('slim', slimPicked.value)
}
