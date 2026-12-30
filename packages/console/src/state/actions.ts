import { signal } from '@preact/signals'
import type { CWSession, RepositoriesView } from '@forge-dev/core'
import { showToast } from '@forge-dev/ui'
import { copyText, errorText, postJson, requestJson } from '../config/api.js'
import { disabledMcpsFor } from '../config/mcps.js'
import { harnessReady } from '../config/models.js'
import { quickHarness, quickModel } from '../config/quickStart.js'
import { kindOf, startBody, startChecks, type Draft, type StartBody, type StartCheck, type StartPlan } from '../config/start.js'
import { getHarnessStyle, keyOf, type QuickType } from '../config/types.js'
import { harnesses, loadHarnesses, supportsIn, watchUntil } from '../hooks/useHarnesses.js'
import { loadAgents } from '../hooks/useModels.js'
import { announceSessionEnv, type StartedEnv } from '../hooks/useInfra.js'
import { loadUpdateCounts } from '../hooks/useSessionUpdates.js'
import { refreshSessionStates, sessionStates } from '../hooks/useSessionStates.js'
import { isCommand, type MenuOption, type PromptAnswer } from '../config/conversation.js'
import {
  GENERAL, NO_PROJECT, addSession, loadConversation, loadProjects, loadPrompt, loadSpaces, loadUpdates, pathOf, projectMap, put, sending, sessionOf, splitKey,
  type SessionView, dropExtra, dropExtrasOf,
} from './live.js'
import { focusComposer, go, HOME, toPage, toProject, toSession } from './nav.js'

export { kindOf } from '../config/start.js'
export type { Draft, StartBody, StartPlan } from '../config/start.js'

/* ── One press is one request, and a failure says why ── */

export const busy = signal<ReadonlySet<string>>(new Set())
export const isBusy = (key: string): boolean => busy.value.has(key)

export async function act<T>(key: string, run: () => Promise<T>, ok?: string): Promise<T | undefined> {
  if (busy.value.has(key)) return undefined
  busy.value = new Set([...busy.value, key])
  try {
    const out = await run()
    if (ok) showToast(ok, 'success')
    return out
  } catch (err) {
    showToast(errorText(err), 'error')
    return undefined
  } finally {
    const rest = new Set(busy.value)
    rest.delete(key)
    busy.value = rest
  }
}

/* ── Drafts: what you wrote stays where you wrote it, wherever you go ── */

export const drafts = signal<Record<string, Draft>>({})
const EMPTY: Draft = { text: '' }
export const draftOf = (key: string): Draft => drafts.value[key] ?? EMPTY
export const setDraft = (key: string, change: Partial<Draft>): void => { drafts.value = { ...drafts.value, [key]: { ...draftOf(key), ...change } } }
// the composer on Home; a project's own is keyed by the project, whose name never starts with a space
export const HOME_DRAFT = ' home'
export const replyKey = (id: string): string => `reply ${id}`

/* ── Starting ── */

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

export async function launch(id: string): Promise<void> {
  await postJson(`/api/cw/launch/${pathOf(id)}`, {})
  await refreshSessionStates()
}

// a session just started reads what is typed only once its agent reports back
async function awake(id: string): Promise<boolean> {
  for (let i = 0; i < 45; i++) {
    await refreshSessionStates()
    const { state, source } = sessionStates.value[id] ?? {}
    // a terminal counts as working from the moment it opens, so only its agent's own word is enough
    if (state === 'waiting' || (state === 'working' && source === 'hook')) { await wait(1200); return true }
    if (state === 'permission') throw new Error('It asks something first. Answer that, then send again')
    await wait(1000)
  }
  return false
}

// what a new session would run on: your pick, else the agent saved for its kind
export function planStart(d: Draft, kind: QuickType, project: string, account: string): StartPlan {
  const own = project === NO_PROJECT ? '' : project
  // a pick that is not ready stays the pick, so what stops it can be said
  const harness = d.harness || quickHarness({ type: kind, project: own, account, projects: projectMap.value })
  // without cw doctor it runs on Claude Code, which can skip
  const skips = harnesses.value?.available ? supportsIn(harnesses.value, harness, 'skip_permissions') : harness === 'claude'
  return { project: own, harness, model: quickModel({ type: kind, model: d.model }, harness), skips }
}

export const checksFor = (d: Draft, kind: QuickType, project: string, account: string): StartCheck[] =>
  startChecks(d, { kind, account, harness: planStart(d, kind, project, account).harness, response: harnesses.value })

// types what a conversation starts with once its agent listens; what cannot be sent stays as its reply
function tell(id: string, text: string): void {
  awake(id).then(async (ok) => {
    if (!ok) throw new Error('It started, but did not take your message')
    await say(id, text)
  }).catch((err: unknown) => {
    setDraft(replyKey(id), { text })
    showToast(errorText(err), 'error')
  })
}

// posts a start, shows the session at once and starts its terminal with no tab open
export async function startSession(body: StartBody): Promise<string> {
  const out = await postJson<{ session: CWSession; env?: StartedEnv }>('/api/cw/start', body)
  const id = addSession(out.session)
  announceSessionEnv(out.env, showToast)
  const first = body.type === 'general' && (body.harness ?? 'claude') === 'claude' ? body.description : undefined
  try {
    await launch(id)
  } catch (err) {
    // the session exists, so starting again would make a second one
    if (first) setDraft(replyKey(id), { text: first })
    showToast(`It was made, but its agent did not start: ${errorText(err)}`, 'error')
    void loadSpaces()
    return id
  }
  void loadSpaces()
  // a conversation has no task file to read its first message from
  if (first) tell(id, first)
  return id
}

// only Claude Code can be typed to; for another agent the message goes to the clipboard
async function handOver(text: string, harness: string): Promise<void> {
  const name = getHarnessStyle(harness).label
  try {
    await navigator.clipboard.writeText(text)
    showToast(`Your message is copied. Paste it into ${name}`)
  } catch {
    showToast(`${name} is open. Copy your message and paste it there`, 'info', { label: 'Copy', run: () => copyText(text, 'Message') })
  }
}

export async function begin(d: Draft, project: string, account: string): Promise<string> {
  await Promise.all([loadAgents(), harnesses.value ?? loadHarnesses()])
  const kind = kindOf(d)
  const stop = checksFor(d, kind, project, account)[0]
  if (stop) throw new Error(stop.text)
  const plan = planStart(d, kind, project, account)
  if (d.asks) plan.skips = false
  const off = plan.harness !== 'claude' ? [] : d.disabledMcps ?? await disabledMcpsFor(plan.project || undefined, account, 'defaults')
  const id = await startSession(startBody(d, kind, account, plan, off))
  if (kind === 'general' && plan.harness !== 'claude' && d.text.trim()) void handOver(d.text.trim(), plan.harness)
  return id
}

// signs an account in: a device code on its page, or the harness's own login in a session
export async function connect(account: string, harness: string): Promise<void> {
  if (supportsIn(harnesses.value, harness, 'headless_login')) return go(toPage('accounts'))
  const out = await postJson<{ session: CWSession }>('/api/cw/start', { type: 'login', account, harness })
  openSession(out.session)
  watchUntil(doctor => harnessReady(doctor, account, harness))
}

/* ── A session ── */

const OPENING_MS = 45_000

async function ensureLive(id: string): Promise<void> {
  const entry = sessionStates.value[id]
  const opening = entry?.state === 'working' && entry.source !== 'hook' && Date.now() - entry.since < OPENING_MS
  if (sessionOf(id)?.live && !opening) return
  if (!opening) await launch(id)
  if (!(await awake(id))) throw new Error('It started, but is not listening yet. Try again in a moment')
}

// updates pasted into the agent's prompt that no reply has sent yet
export const pasted = signal<Record<string, number>>({})

export async function sendUpdate(id: string, updateId: string): Promise<void> {
  await ensureLive(id)
  await postJson(`/api/cw/updates/${pathOf(id)}/send`, { id: updateId })
  put(pasted, id, (pasted.value[id] ?? 0) + 1)
  await loadUpdates(id)
  void loadUpdateCounts()
}

export async function say(id: string, text: string): Promise<void> {
  const command = isCommand(text)
  if (command && pasted.value[id]) throw new Error('An update waits in its prompt. Send a reply first, then the command')
  await ensureLive(id)
  const [project, sessionDir] = splitKey(id)
  if (command) {
    if (sessionStates.value[id]?.state === 'permission') throw new Error('Answer what it asks first')
    await postJson('/api/cw/terminal/command', { project, sessionDir, line: text })
  } else {
    await postJson(`/api/cw/reply/${pathOf(id)}`, { text })
    put(sending, id, [...(sending.value[id] ?? []), { text, at: Date.now() }])
    put(pasted, id, 0)
  }
  void refreshSessionStates()
  setTimeout(() => { void loadConversation(id) }, 700)
}

// ends the turn, not the session; a message it had not begun to answer comes back to an empty reply
export async function interrupt(id: string): Promise<void> {
  const { restored } = await postJson<{ restored: string | null }>(`/api/cw/interrupt/${pathOf(id)}`, {})
  if (restored) {
    put(pasted, id, 0)
    put(sending, id, [])
    if (!draftOf(replyKey(id)).text) setDraft(replyKey(id), { text: restored })
  }
  await refreshSessionStates()
  void loadConversation(id)
}

export async function answer(id: string, value: PromptAnswer): Promise<void> {
  await postJson(`/api/cw/permission/${pathOf(id)}`, { answer: value })
  await refreshSessionStates()
}

export async function choose(id: string, option: MenuOption): Promise<void> {
  await postJson(`/api/cw/choice/${pathOf(id)}`, { index: option.index, label: option.label })
  await refreshSessionStates()
  // a question may show the next one in the same state
  setTimeout(() => { void loadPrompt(id) }, 600)
}

export async function markSeen(id: string, ids?: string[]): Promise<void> {
  await postJson(`/api/cw/updates/${pathOf(id)}/seen`, ids ? { ids } : { all: true })
  await loadUpdates(id)
  void loadUpdateCounts()
}

export async function checkUpdates(id: string): Promise<void> {
  await loadUpdates(id, true)
  void loadUpdateCounts()
}

export async function stopTerminal(id: string): Promise<void> {
  const [project, sessionDir] = splitKey(id)
  await postJson('/api/cw/terminal/kill', { project, sessionDir })
  put(pasted, id, 0)
}

export async function restart(id: string): Promise<void> {
  await stopTerminal(id)
  await launch(id)
}

export async function finish(s: SessionView): Promise<void> {
  const out = await postJson<{ envError?: string }>('/api/cw/done', { project: s.cw.project, task: s.cw.type === 'review' ? s.cw.pr : s.cw.task, type: s.cw.type, sessionDir: s.dir })
  if (out.envError) showToast(out.envError, 'error')
  dropExtra(s.id)
  await loadSpaces()
  await refreshSessionStates()
}

/* ── Projects ── */

export async function moveProject(project: string, toAccount: string): Promise<void> {
  await postJson('/api/cw/move-project', { project, toAccount })
  await loadProjects()
}

// whether its folder went too
export async function removeProject(project: string, deleteFiles: boolean): Promise<boolean> {
  const out = await postJson<{ filesDeleted?: boolean }>('/api/cw/delete-project', { project, deleteFiles })
  await loadProjects()
  if (!projectMap.value[project]) dropExtrasOf(project)
  await loadSpaces()
  if (projectMap.value[project]) throw new Error('CW could not remove it. It is still in the list')
  return out.filesDeleted === true
}

export async function registerProject(path: string, account: string, alias?: string): Promise<string> {
  const out = await postJson<{ project: string }>('/api/cw/register-project', { path, account, alias: alias || undefined })
  await loadProjects()
  return out.project
}

export const repositories = signal<Record<string, string>>({})
export async function loadRepositories(): Promise<void> {
  const out = await requestJson<RepositoriesView>('GET', '/api/cw/repositories').catch(() => null)
  if (out) repositories.value = Object.fromEntries(Object.entries(out.repositories).map(([name, r]) => [name, r.url]))
}

export const cwProject = (project: string): string => (project === NO_PROJECT ? GENERAL : project)

// opens a session something else started, which CW may not list yet
export function openSession(session: CWSession): void {
  const id = keyOf(session)
  if (!sessionOf(id)) addSession(session)
  go(toSession(id))
  void loadSpaces()
}

// fills a composer instead of starting, for what still needs a choice
export function startFrom(project: string | undefined, draft: Draft): void {
  const place = !project && draft.kind === 'general' ? { project: NO_PROJECT } : {}
  drafts.value = { ...drafts.value, [project ?? HOME_DRAFT]: { ...place, ...draft } }
  go(project ? toProject(project) : HOME, { then: focusComposer })
}
