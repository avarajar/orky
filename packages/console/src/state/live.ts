import { computed, signal, type Signal } from '@preact/signals'
import type { CWSession, FoundPullRequest, SessionStateEntry, SubagentsView, UpdatesView } from '@forge-dev/core'
import { requestJson } from '../config/api.js'
import { prStatus } from '../config/review.js'
import { getHarnessStyle, sessionDirOf, keyOf } from '../config/types.js'
import type { ProjectMap } from '../config/quickStart.js'
import { ago, dialogOf, gist, nameWords, toolWords, taskTitle, ticketIdOf, type ViewState } from '../config/words.js'
import { lastAgentText, mergeConversation, stillSending, type ConversationItem, type PromptInfo } from '../config/conversation.js'
import { formatCost, formatTokens, parseMetrics, type TerminalMetrics } from '../config/metrics.js'
import { loadReviewState, reviewEntries } from '../hooks/useTaskReview.js'
import { sessionStates } from '../hooks/useSessionStates.js'
import { ticketStatuses, updateCounts } from '../hooks/useSessionUpdates.js'
import { kept } from './storage.js'

// Every session and project as the console draws them, derived from what the server last answered.

export const NO_PROJECT = 'No project'
export const GENERAL = '__general'

export type SessionKind = 'task' | 'review' | 'loop' | 'general' | 'create' | 'login'

export interface SessionAsk {
  tool: string
  // "<tool>: <target>", empty when another menu is open
  command: string
  question: string
  prompt: PromptInfo | null
  // the whole command or change, as its terminal shows it
  detail: string
}

export interface SessionView {
  id: string
  cw: CWSession
  dir: string
  // a CW project's name, or NO_PROJECT
  project: string
  kind: SessionKind
  harness: string
  harnessName: string
  model: string
  account: string
  live: boolean
  archived: boolean
  state: ViewState
  // one line on what it does or asks
  says: string
  ask: SessionAsk | null
  title: string
  // its ticket id, or "PR #12" for a review
  ticket: string
  at: number
  since: string
  branch: string | null
  base: string
  prs: FoundPullRequest[]
  pr: FoundPullRequest | null
  added?: number
  deleted?: number
  files?: number
  uncommitted: number
  commits: number
  context: number | null
  tokens: string | null
  cost: string | null
  helping: number
  fresh: number
}

export interface ProjectView {
  // the CW name
  id: string
  title: string
  // false for NO_PROJECT and for projects only seen in sessions
  registered: boolean
  folder: string
  account: string
  type?: string
  hue: number
  last: number
}

/* ── What the server last answered ── */

export const spaces = signal<CWSession[]>([])
// started here and not in CW's list yet; a login never is
const extras = signal<CWSession[]>([])
export const projectMap = signal<ProjectMap & Record<string, { type?: string }>>({})
export const accounts = signal<string[]>([])
export const ready = signal(false)
export const lost = signal(false)
export const conversations = signal<Record<string, ConversationItem[] | null>>({})
export const prompts = signal<Record<string, PromptInfo | null>>({})
export const dialogs = signal<Record<string, string>>({})
export const screens = signal<Record<string, Partial<TerminalMetrics>>>({})
export const subagents = signal<Record<string, SubagentsView>>({})
export const updateViews = signal<Record<string, UpdatesView>>({})
// messages sent and not yet in the transcript
export const sending = signal<Record<string, Array<{ text: string; at: number }>>>({})
export const pageTitles = signal<Record<string, string>>({})

const titles = signal<Record<string, string>>(kept.get('titles', {}))
// the wait each session was marked read on
const readAt = signal<Record<string, number>>(kept.get('read', {}))
// one tick every half minute, so "5 min" moves on its own
export const clock = signal(Date.now())

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)
export const put = <T>(s: Signal<Record<string, T>>, key: string, value: T): void => {
  if (!same(s.value[key], value)) s.value = { ...s.value, [key]: value }
}
const forget = <T>(s: Signal<Record<string, T>>, key: string): void => {
  if (!(key in s.value)) return
  const { [key]: _gone, ...rest } = s.value
  s.value = rest
}

/* ── Sessions ── */

export const splitKey = (id: string): [string, string] => {
  const i = id.indexOf('::')
  return [id.slice(0, i), id.slice(i + 2)]
}
export const pathOf = (id: string): string => splitKey(id).map(encodeURIComponent).join('/')

const gists = new Map<string, { text: string; out: ReturnType<typeof gist> }>()
const gistOf = (id: string, items: ConversationItem[] | null | undefined) => {
  const text = items ? lastAgentText(items) : ''
  const hit = gists.get(id)
  if (hit?.text === text) return hit.out
  const out = gist(text)
  gists.set(id, { text, out })
  return out
}

function titleOf(cw: CWSession, id: string): string {
  const name = cw.task ?? cw.pr ?? ''
  const known = titles.value[id]
  if (cw.type === 'login') return `Sign in to ${cw.account}`
  const text = cw.type === 'review' ? known ?? `Review of #${cw.pr}`
    : cw.type === 'general' ? cw.task || cw.firstPrompt || conversations.value[id]?.find(i => i.role === 'user')?.text?.slice(0, 90) || 'Conversation'
    : known ?? taskTitle(name)
  return text.replace(/\s+/g, ' ').trim()
}

function stateOf(id: string, entry: SessionStateEntry | undefined, archived: boolean, pr: FoundPullRequest | null, helping: number): Pick<SessionView, 'state' | 'says' | 'ask'> {
  if (!entry || entry.state === 'exited') {
    if (archived) return { state: 'done', says: 'Done', ask: null }
    const says = entry?.exitCode ? `Stopped with code ${entry.exitCode}` : ticketStatuses.value[id] || (pr ? `PR ${prStatus(pr).label.toLowerCase()}` : 'Paused')
    return { state: 'idle', says, ask: null }
  }
  const last = gistOf(id, conversations.value[id])
  if (entry.state === 'working') {
    const doing = toolWords(subagents.value[id]?.main?.tool) || 'Working'
    return { state: 'working', says: helping ? `${doing}, ${helping} subagent${helping > 1 ? 's' : ''} running` : doing, ask: null }
  }
  if (entry.state === 'permission') {
    const prompt = prompts.value[id] ?? null
    const tool = entry.permission?.tool ?? ''
    const says = (prompt?.menu?.question || prompt?.prompt?.question || (tool ? `Wants to use ${tool}` : 'Asks something in its terminal')).replace(/\s+/g, ' ')
    const command = entry.permission ? [tool, entry.permission.target].filter(Boolean).join(': ') : ''
    return { state: prompt?.menu ? 'question' : 'permission', says, ask: { tool, command, question: says, prompt, detail: dialogs.value[id] ?? '' } }
  }
  if (entry.state === 'error') return { state: 'error', says: last.text || 'Stopped on an error. Its terminal says why', ask: null }
  if (entry.state === 'waiting') {
    return { state: readAt.value[id] === entry.since ? 'idle' : last.asks ? 'question' : 'unread', says: last.text || 'Waiting for you', ask: null }
  }
  return { state: 'idle', says: last.text || 'Open, nothing running', ask: null }
}

const everySession = computed(() => {
  const listed = new Set(spaces.value.map(keyOf))
  return [...extras.value.filter(s => !listed.has(keyOf(s))), ...spaces.value]
})

export const sessions = computed<SessionView[]>(() => {
  const now = clock.value
  return everySession.value.map((cw) => {
    const id = keyOf(cw)
    const entry = sessionStates.value[id]
    const live = Boolean(entry && entry.state !== 'exited')
    const review = reviewEntries.value[id]?.state ?? null
    const pr = review?.pr.status === 'found' ? review.pr : null
    const name = cw.task ?? cw.pr ?? ''
    const archived = cw.status === 'done'
    const helping = (subagents.value[id]?.agents ?? []).filter(a => a.state !== 'done').length
    const metrics = live ? screens.value[id] ?? {} : {}
    const at = live ? entry.since : Date.parse(cw.last_opened) || 0
    return {
      id, cw, dir: sessionDirOf(cw), project: cw.project === GENERAL ? NO_PROJECT : cw.project,
      kind: cw.type as SessionKind, harness: cw.harness ?? 'claude', harnessName: getHarnessStyle(cw.harness).label, model: cw.model ?? '', account: cw.account,
      live, archived, ...stateOf(id, entry, archived, pr, helping),
      title: titleOf(cw, id),
      ticket: cw.type === 'review' ? `PR #${cw.pr}` : cw.type === 'task' || cw.type === 'loop' ? ticketIdOf(name, cw.source_url) : '',
      at, since: ago(at, now),
      branch: cw.type === 'general' || cw.type === 'login' ? null : review?.branch ?? (cw.type === 'task' ? `task/${name.split('/').pop()}` : null),
      base: review?.base ?? cw.base_branch ?? '',
      prs: review?.prs ?? [], pr,
      added: review?.diff?.insertions, deleted: review?.diff?.deletions, files: review?.diff?.files,
      uncommitted: review?.uncommitted ?? 0, commits: review?.commits ?? 0,
      context: metrics.context ?? null,
      tokens: metrics.tokens == null ? null : formatTokens(metrics.tokens),
      cost: metrics.cost == null ? null : formatCost(metrics.cost),
      helping, fresh: updateCounts.value[id] ?? 0,
    }
  })
})

const byId = computed(() => new Map(sessions.value.map(s => [s.id, s])))
export const sessionOf = (id: string): SessionView | undefined => byId.value.get(id)
export const sessionsIn = (project: string): SessionView[] => sessions.value.filter(s => s.project === project && !s.archived)

// only these have a branch, a ticket and pull requests
export const hasGit = (s: SessionView): boolean => s.kind === 'task' || s.kind === 'review' || s.kind === 'loop'

const NEED: ViewState[] = ['permission', 'question', 'error']
export const needs = (s: SessionView): boolean => s.live && NEED.includes(s.state)
export const waits = (s: SessionView): boolean => needs(s) || s.state === 'unread'
export type Group = 'need' | 'work' | 'ready' | 'quiet'
export const groupOf = (s: SessionView): Group => (needs(s) ? 'need' : s.state === 'working' ? 'work' : s.state === 'unread' ? 'ready' : 'quiet')
export const GROUPS: Array<[Group, string]> = [['need', 'Waiting on you'], ['work', 'Working'], ['ready', 'Ready for you'], ['quiet', 'Quiet']]
export { STATE_WORD } from '../config/words.js'
const urgency = (s: SessionView) => [...NEED, 'unread'].indexOf(s.state)
export const byUrgency = (a: SessionView, b: SessionView): number => urgency(a) - urgency(b) || a.at - b.at
export const waiting = computed(() => sessions.value.filter(s => !s.archived && waits(s)).sort(byUrgency))

/* ── Projects ── */

// a project keeps the hue it got; they take the six in turn, newest first
const hues: Record<string, number> = kept.get('hues', {})
// the order is settled when the console opens, so projects do not jump while you work
const settled = new Map<string, number>()

export const projects = computed<ProjectView[]>(() => {
  const list = sessions.value
  const names = new Set([...Object.keys(projectMap.value), ...list.map(s => s.project)])
  const views = [...names].map((id): ProjectView => {
    const cw = projectMap.value[id]
    const own = list.filter(s => s.project === id && !s.archived)
    return {
      id, title: pageTitles.value[id] || (id === NO_PROJECT ? id : nameWords(id)), registered: Boolean(cw),
      folder: cw?.path ?? '', account: cw?.account || own[0]?.account || accounts.value[0] || 'default', type: cw?.type,
      hue: 1, last: Math.max(0, ...own.map(s => (s.live ? clock.value : s.at))),
    }
  })
  const known = Object.keys(hues).length
  for (const p of [...views].sort((a, b) => b.last - a.last)) p.hue = hues[p.id] ??= (Object.keys(hues).length % 6) + 1
  if (ready.value && Object.keys(hues).length !== known) kept.set('hues', hues)
  if (ready.value) for (const p of views) if (!settled.has(p.id)) settled.set(p.id, -p.last)
  const order = (p: ProjectView) => settled.get(p.id) ?? 0
  return views.sort((a, b) => order(a) - order(b) || b.last - a.last || a.id.localeCompare(b.id))
})

const projectsById = computed(() => new Map(projects.value.map(p => [p.id, p])))
export const projectOfId = (id: string): ProjectView | undefined => projectsById.value.get(id)

/* ── Reading ── */

const get = <T>(path: string) => requestJson<T>('GET', `/api/cw/${path}`)
// one request at a time for each thing read
const inFlight = new Map<string, Promise<void>>()
function once(key: string, run: () => Promise<void>): Promise<void> {
  const pending = inFlight.get(key)
  if (pending) return pending
  const p = run().catch(() => {}).finally(() => { inFlight.delete(key) })
  inFlight.set(key, p)
  return p
}

export const loadSpaces = () => once('spaces', async () => {
  try {
    const next = await get<CWSession[]>('spaces')
    if (!same(next, spaces.value)) spaces.value = next
    // once listed, the list alone says whether it is still there
    const listed = new Set(next.map(keyOf))
    if (extras.value.some(x => listed.has(keyOf(x)))) extras.value = extras.value.filter(x => !listed.has(keyOf(x)))
    lost.value = false
  } catch (err) {
    // only a server that does not answer is lost; an error of its own is not
    if (err instanceof TypeError) lost.value = true
    throw err
  }
})
export const loadProjects = () => once('projects', async () => {
  const next = await get<ProjectMap>('projects')
  if (!same(next, projectMap.value)) projectMap.value = next
})
export const loadAccounts = () => once('accounts', async () => { accounts.value = await get<string[]>('accounts') })

function settleSending(id: string, items: ConversationItem[]): void {
  const mine = sending.value[id]
  const left = mine && stillSending(mine, items, Date.now())
  if (left && left.length !== mine.length) put(sending, id, left)
}

export const loadConversation = (id: string) => once(`conv ${id}`, async () => {
  const s = sessionOf(id)
  if (!s || s.harness !== 'claude') return
  let items: ConversationItem[]
  try {
    items = (await get<{ items: ConversationItem[] }>(`conversation/${pathOf(id)}?limit=200`)).items
  } catch {
    if (!(id in conversations.value)) put(conversations, id, null)
    settleSending(id, [])
    return
  }
  // the server reads the end of the transcript, so what was already here stays above it
  put(conversations, id, mergeConversation(conversations.value[id] ?? [], items))
  settleSending(id, items)
})

export const loadPrompt = (id: string) => once(`prompt ${id}`, async () => {
  // an answer read for an earlier question is never shown under the next one
  for (;;) {
    const since = sessionStates.value[id]?.since
    const [prompt, detail] = await Promise.all([
      get<PromptInfo>(`permission/${pathOf(id)}`).catch(() => null),
      get<{ screen: string }>(`screen/${pathOf(id)}`).then(r => dialogOf(r.screen), () => ''),
    ])
    if (sessionStates.value[id]?.since !== since) continue
    put(prompts, id, prompt)
    put(dialogs, id, detail)
    return
  }
})

export const loadSubagents = (id: string) => once(`subs ${id}`, async () => {
  if (sessionOf(id)?.harness === 'claude') put(subagents, id, await get<SubagentsView>(`subagents/${pathOf(id)}`))
})

const loadScreen = (id: string) => once(`screen ${id}`, async () => {
  const { screen } = await get<{ screen: string }>(`screen/${pathOf(id)}`)
  put(screens, id, { ...screens.value[id], ...parseMetrics(screen.slice(-4000)) })
})

export const loadUpdates = (id: string, fresh = false) => once(`updates ${id} ${fresh}`, async () => {
  const view = await get<UpdatesView>(`updates/${pathOf(id)}${fresh ? '?fresh=1' : ''}`)
  put(updateViews, id, view)
  const named = view.sources.find(x => x.source !== 'github' && x.title) ?? view.sources.find(x => x.title)
  if (named?.title && titles.value[id] !== named.title) {
    titles.value = { ...titles.value, [id]: named.title }
    kept.set('titles', titles.value)
  }
})

export const loadReview = (id: string, fresh = false, first = fresh): Promise<unknown> => {
  const s = sessionOf(id)
  return !s || !hasGit(s) ? Promise.resolve() : loadReviewState(s.cw, fresh, first)
}

// a page that only shows it: what was read in the last minute is good enough
export const showReview = (id: string): void => { if (Date.now() - (reviewEntries.value[id]?.at ?? 0) > 60_000) void loadReview(id) }

export function markRead(id: string): void {
  const entry = sessionStates.value[id]
  if (!entry) return
  readAt.value = { ...readAt.value, [id]: entry.since }
  kept.set('read', readAt.value)
}

// a session the server just made, shown before CW lists it
export function addSession(cw: CWSession): string {
  const id = keyOf(cw)
  extras.value = [cw, ...extras.value.filter(x => keyOf(x) !== id)]
  return id
}
export const dropExtra = (id: string): void => { extras.value = extras.value.filter(x => keyOf(x) !== id) }
export const dropExtrasOf = (project: string): void => { extras.value = extras.value.filter(x => x.project !== project) }

/* ── Keeping up ── */

// the session on screen is read closely, the rest now and then
export const watched = signal<string | null>(null)

export function readClosely(id: string | null): void {
  watched.value = id
  const s = id ? sessionOf(id) : undefined
  if (!id || !s) return
  void loadConversation(id)
  void loadUpdates(id)
  void loadReview(id, false, true)
  if (!s.live) return
  void loadSubagents(id)
  void loadScreen(id)
  if (sessionStates.value[id]?.state === 'permission') void loadPrompt(id)
}

const liveIds = () => sessions.value.filter(s => s.live).map(s => s.id)

// a changed state means something new to read
function onStates(before: Record<string, SessionStateEntry>, now: Record<string, SessionStateEntry>): void {
  for (const id of liveIds()) {
    const a = before[id], b = now[id]
    if (a?.since === b.since && a.state === b.state) continue
    void loadConversation(id)
    void loadSubagents(id)
    if (b.state === 'permission') {
      forget(prompts, id)
      void loadPrompt(id)
    }
    if (a && b.state !== 'working') void loadReview(id)
  }
}

// its conversation is growing: a turn runs, a reply is on its way, or it just stopped
const busyNow = (id: string): boolean => {
  const entry = sessionStates.value[id]
  return Boolean(sending.value[id]?.length) || Boolean(entry && (entry.state === 'working' || entry.state === 'permission' || Date.now() - entry.since < 10_000))
}

async function inTurns(ids: string[], at: number, run: (id: string) => Promise<void>): Promise<void> {
  const left = [...ids]
  await Promise.all(Array.from({ length: at }, async () => { while (left.length) await run(left.shift()!) }))
}

export async function startLive(): Promise<void> {
  const seen = () => document.visibilityState === 'visible'
  const every = (ms: number, run: () => void) => { setInterval(() => { if (seen()) run() }, ms) }
  let before = sessionStates.value
  sessionStates.subscribe((now) => {
    const was = before
    before = now
    if (was !== now && ready.value) queueMicrotask(() => onStates(was, now))
  })
  await Promise.all([loadSpaces(), loadProjects(), loadAccounts()])
  ready.value = true
  onStates({}, sessionStates.value)
  for (const id of liveIds()) { void loadScreen(id); void loadReview(id) }
  // titles and new comments of every open ticket and pull request, four at a time
  void inTurns(sessions.value.filter(s => !s.archived && hasGit(s)).map(s => s.id), 4, id => loadUpdates(id))
  let counted = updateCounts.value
  updateCounts.subscribe((now) => {
    const ids = [...new Set([...Object.keys(counted), ...Object.keys(now)])].filter(id => counted[id] !== now[id])
    counted = now
    if (ids.length) queueMicrotask(() => { void inTurns(ids, 4, id => loadUpdates(id)) })
  })
  every(10_000, () => { void loadSpaces() })
  every(60_000, () => { void loadProjects() })
  every(30_000, () => { clock.value = Date.now() })
  every(2000, () => {
    const id = watched.value
    if (!id || !sessionOf(id)?.live) return
    if (busyNow(id)) void loadConversation(id)
    void loadSubagents(id)
    if (sessionStates.value[id]?.state === 'permission') void loadPrompt(id)
  })
  every(10_000, () => {
    for (const id of liveIds()) {
      void loadScreen(id)
      if (id === watched.value) {
        if (!busyNow(id)) void loadConversation(id)
        continue
      }
      void loadSubagents(id)
      if (sessionStates.value[id]?.state === 'permission') void loadPrompt(id)
    }
  })
  every(60_000, () => {
    const id = watched.value
    if (!id) return
    void loadUpdates(id)
    void loadReview(id, true)
  })
  document.addEventListener('visibilitychange', () => { if (seen()) { clock.value = Date.now(); void loadSpaces() } })
}
