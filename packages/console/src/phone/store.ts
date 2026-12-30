import { signal } from '@preact/signals'
import type { CWSession, SessionStateEntry, UpdatesView } from '@forge-dev/core'
import { showToast } from '@forge-dev/ui'
import { phoneFetch, phonePost } from './phoneApi.js'
import { type PhoneMe } from './config.js'
import { gist } from '../config/words.js'
import { sessionMcpsUrl, toolsUrl, type SessionMcps, type ToolsInfo } from '../config/mcps.js'
import { lastAgentLine, type ConversationItem, type PromptInfo, lastAgentText, type PromptAnswer } from '../config/conversation.js'

// the phone's own copies of what the desktop console polls, read through phoneFetch so a 401 or a dead Mac shows
export const phoneSpaces = signal<CWSession[] | null>(null)
export const phoneStates = signal<Record<string, SessionStateEntry>>({})
export const phoneMe = signal<PhoneMe | null>(null)
// unread comments per session on its ticket, page and pull requests
export const phoneUpdateCounts = signal<Record<string, number>>({})

const STATES_MS = 2000
const SPACES_MS = 10_000
const ME_MS = 30_000
const UPDATES_MS = 30_000

export async function loadSpaces(): Promise<void> {
  const res = await phoneFetch<CWSession[]>('/api/cw/spaces')
  if (res.ok && Array.isArray(res.data)) phoneSpaces.value = res.data
}

export async function loadStates(): Promise<void> {
  const res = await phoneFetch<{ states: Record<string, SessionStateEntry> }>('/api/cw/session-states')
  if (res.ok && res.data?.states) phoneStates.value = res.data.states
}

// keep-awake for the header; until the route exists the header shows nothing
export async function loadMe(): Promise<void> {
  const res = await phoneFetch<PhoneMe>('/api/phone/me')
  phoneMe.value = res.ok && res.data?.keepAwake ? res.data : null
}

export async function loadUpdateCounts(): Promise<void> {
  const res = await phoneFetch<{ counts: Record<string, number> }>('/api/cw/updates')
  if (res.ok && res.data?.counts) phoneUpdateCounts.value = res.data.counts
}

// Retry and coming back to the app: everything at once
export const refreshPhone = () => Promise.all([loadStates(), loadSpaces(), loadMe(), loadUpdateCounts()]).then(() => undefined)

let users = 0
let timers: Array<ReturnType<typeof setInterval>> = []
const visible = () => document.visibilityState === 'visible'
const onVisibility = () => { if (visible()) void refreshPhone() }

// polls while anyone watches and the app is on screen; a hidden web app asks for nothing
export function watchPhoneData(): () => void {
  if (users++ === 0) {
    void refreshPhone()
    timers = [
      setInterval(() => { if (visible()) void loadStates() }, STATES_MS),
      setInterval(() => { if (visible()) void loadSpaces() }, SPACES_MS),
      setInterval(() => { if (visible()) void loadMe() }, ME_MS),
      setInterval(() => { if (visible()) void loadUpdateCounts() }, UPDATES_MS),
    ]
    document.addEventListener('visibilitychange', onVisibility)
  }
  return () => {
    if (--users > 0) return
    timers.forEach(clearInterval)
    timers = []
    document.removeEventListener('visibilitychange', onVisibility)
  }
}

// a session with no terminal starts on the Mac with no console open; Orky leaves a live one as it is
export async function resumeSession(project: string, sessionDir: string): Promise<boolean> {
  const res = await phonePost<{ ok: true; live: boolean }>(sessionApi('launch', project, sessionDir), {})
  if (!res.ok) {
    if (res.kind === 'refused') showToast(`Could not resume it: ${res.error}`, 'error')
    return false
  }
  if (!res.data.live) showToast('Resumed on the Mac', 'success')
  void loadStates()
  return true
}

/* ── Acting on one session ── */

export const sessionApi = (what: string, project: string, sessionDir: string) =>
  `/api/cw/${what}/${encodeURIComponent(project)}/${encodeURIComponent(sessionDir)}`

// the Mac re-reads the prompt first: one already answered there comes back refused, and the card refreshes
export async function answerPermission(project: string, sessionDir: string, answer: PromptAnswer): Promise<boolean> {
  const res = await phonePost<{ ok: true; option: { key: string; label: string } }>(sessionApi('permission', project, sessionDir), { answer })
  if (!res.ok) {
    if (res.kind === 'refused') showToast(res.status === 409 ? `Not sent: ${res.error}` : `Could not answer: ${res.error}`, 'error')
    void loadStates()
    return false
  }
  void loadStates()
  return true
}

export async function sendReply(project: string, sessionDir: string, text: string): Promise<boolean> {
  const res = await phonePost<{ ok: true }>(sessionApi('reply', project, sessionDir), { text })
  if (!res.ok) {
    if (res.kind === 'refused') showToast(`Not sent: ${res.error}`, 'error')
    return false
  }
  void loadStates()
  return true
}

// Claude Code's Remote Control: the session's link on claude.ai, for the Claude app signed in as `account`
export async function openRemoteControl(project: string, sessionDir: string): Promise<{ url: string; account: string | null } | null> {
  // the Mac waits up to 15 s for Claude Code to show the link, so the phone waits longer than that
  const res = await phonePost<{ url: string; account: string | null }>(sessionApi('remote-control', project, sessionDir), {}, 30_000)
  if (res.ok) return res.data
  if (res.kind === 'refused') showToast(res.error ?? 'Remote Control did not start', 'error')
  return null
}

export const conversationUrl = (project: string, sessionDir: string, query = '') => `${sessionApi('conversation', project, sessionDir)}${query}`

// a waiting card shows what the session last said; read once per wait
export interface PhoneAsk { text: string; asks: boolean }
export const phoneAsks = signal<Record<string, PhoneAsk>>({})
const askFor = new Map<string, number>()

export async function loadAsk(key: string, project: string, sessionDir: string, since: number): Promise<void> {
  if (askFor.get(key) === since) return
  askFor.set(key, since)
  const res = await phoneFetch<{ items: ConversationItem[] }>(conversationUrl(project, sessionDir, '?limit=20'))
  const items = res.ok ? res.data.items : []
  const line = lastAgentLine(items)
  const said = gist(lastAgentText(items))
  const next = { ...phoneAsks.value }
  if (line) next[key] = { text: said.text || line, asks: said.asks }
  else delete next[key]
  phoneAsks.value = next
}

/* ── A session's tools ── */

export interface SessionTools { tools: ToolsInfo | null; mcps: SessionMcps | null }
export const phoneTools = signal<Record<string, SessionTools>>({})

// what Claude Code loads for the session's project and account, and which of them the session has turned off
export async function loadTools(session: CWSession): Promise<SessionTools | null> {
  const dir = session.sessionDir
  if (!dir) return null
  const [tools, mcps] = await Promise.all([
    phoneFetch<ToolsInfo>(toolsUrl(session.project, session.account)),
    phoneFetch<SessionMcps>(sessionMcpsUrl(session.project, dir)),
  ])
  const value = { tools: tools.ok ? tools.data : null, mcps: mcps.ok ? mcps.data : null }
  phoneTools.value = { ...phoneTools.value, [`${session.project}::${dir}`]: value }
  return value
}

export async function saveSessionMcps(session: CWSession, disabledMcps: string[]): Promise<boolean> {
  const dir = session.sessionDir
  if (!dir) return false
  const res = await phoneFetch<SessionMcps>(sessionMcpsUrl(session.project, dir), {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ disabledMcps }),
  })
  if (!res.ok) {
    if (res.kind === 'refused') showToast(`Not saved: ${res.error}`, 'error')
    return false
  }
  const key = `${session.project}::${dir}`
  phoneTools.value = { ...phoneTools.value, [key]: { tools: phoneTools.value[key]?.tools ?? null, mcps: res.data } }
  return true
}

// as closing its tab on the Mac: the terminal stops and the session stays listed, no longer waiting on you; Resume brings it back
export async function closeSession(project: string, sessionDir: string): Promise<boolean> {
  const res = await phonePost<{ ok: true }>('/api/cw/terminal/kill', { project, sessionDir })
  if (!res.ok) {
    if (res.kind === 'refused') showToast(`Could not close it: ${res.error}`, 'error')
    return false
  }
  const key = `${project}::${sessionDir}`
  const { [key]: _closed, ...rest } = phoneStates.value
  phoneStates.value = rest
  void loadStates()
  return true
}

// Claude Code reads its tools when it starts: stop the terminal and start it again (CW resumes the conversation)
export async function restartSession(session: CWSession): Promise<boolean> {
  const dir = session.sessionDir
  if (!dir) return false
  const killed = await phonePost<{ ok: true }>('/api/cw/terminal/kill', { project: session.project, sessionDir: dir })
  if (!killed.ok) return false
  const ok = await resumeSession(session.project, dir)
  if (ok) void loadTools(session)
  return ok
}

// the prompt a session in `permission` shows, read once per prompt
export const phonePrompts = signal<Record<string, PromptInfo>>({})
const promptFor = new Map<string, number>()

// one option of a menu: the Mac moves to it, checks the screen and presses Enter. A question Claude asks may
// show the next one in the same state, so the menu is read again shortly after
export async function answerChoice(project: string, sessionDir: string, option: { index: number; label: string }, since: number): Promise<boolean> {
  const res = await phonePost<{ ok: true }>(sessionApi('choice', project, sessionDir), { index: option.index, label: option.label })
  const key = `${project}::${sessionDir}`
  promptFor.delete(key)
  setTimeout(() => { void loadStates(); void loadPrompt(key, project, sessionDir, since) }, 800)
  if (!res.ok) {
    if (res.kind === 'refused') showToast(`Not sent: ${res.error}`, 'error')
    return false
  }
  return true
}

export async function loadPrompt(key: string, project: string, sessionDir: string, since: number): Promise<void> {
  if (promptFor.get(key) === since) return
  promptFor.set(key, since)
  const res = await phoneFetch<PromptInfo>(sessionApi('permission', project, sessionDir))
  if (res.ok) phonePrompts.value = { ...phonePrompts.value, [key]: res.data }
  else promptFor.delete(key)
}

/* ── Comments on a session's ticket and pull requests ── */

export const phoneUpdates = signal<Record<string, UpdatesView>>({})

export async function loadSessionUpdates(project: string, sessionDir: string): Promise<void> {
  const res = await phoneFetch<UpdatesView>(sessionApi('updates', project, sessionDir))
  if (res.ok) phoneUpdates.value = { ...phoneUpdates.value, [`${project}::${sessionDir}`]: res.data }
}

export async function markUpdatesSeen(project: string, sessionDir: string, ids: string[] | 'all'): Promise<boolean> {
  const res = await phonePost(`${sessionApi('updates', project, sessionDir)}/seen`, ids === 'all' ? { all: true } : { ids })
  if (!res.ok && res.kind === 'refused') showToast(res.error ?? 'Could not mark it seen', 'error')
  await Promise.all([loadSessionUpdates(project, sessionDir), loadUpdateCounts()])
  return res.ok
}

// pastes the comment into the session's terminal on the Mac, without Enter; a closed session is resumed first
export async function sendUpdate(project: string, sessionDir: string, id: string): Promise<boolean> {
  const res = await phonePost(`${sessionApi('updates', project, sessionDir)}/send`, { id })
  if (!res.ok) {
    if (res.kind === 'refused') showToast(res.status === 409 ? 'Resume the session on the Mac first, then send it' : res.error ?? 'Could not send it', 'error')
    return false
  }
  showToast('Pasted into the terminal; reply with it or press Enter on the Mac', 'success')
  await Promise.all([loadSessionUpdates(project, sessionDir), loadUpdateCounts()])
  return true
}
