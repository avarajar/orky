import type { CWSession, SessionState, SessionStateEntry } from '@forge-dev/core'
import { laneSessions } from '../config/lane.js'
import { sessionKey, sessionLabel } from '../config/types.js'
import { missingFor, type VoiceCommand, type VoiceMissing } from '../config/voiceCommand.js'
import type { ProjectMap, QuickStart } from '../config/quickStart.js'
import { taskTitle, type ViewState } from '../config/words.js'
import type { MenuOption, PromptAnswer, PromptInfo } from '../config/conversation.js'
import { loadedMcps, type SessionMcps, type ToolsInfo } from '../config/mcps.js'

type States = Record<string, SessionStateEntry>

// one session on the phone's list, with the one thing to do about it
export interface PhoneCard {
  key: string
  session: CWSession
  label: string
  state: SessionState | null
  // how long it has been in its state; null without a live state
  waitMs: number | null
  // what it asks: "<tool>: <target>" for a permission; a waiting session's last message comes with the conversation
  ask: string | null
  action: 'permission' | 'reply' | 'open' | 'resume'
  // it has a terminal on the Mac right now
  live: boolean
}

const IDLE_TODAY_MAX = 10

function cardOf(session: CWSession, states: States, now: number): PhoneCard {
  const key = sessionKey(session)
  const entry = states[key]
  const live = Boolean(entry && entry.state !== 'exited')
  const permission = entry?.state === 'permission' ? entry.permission : undefined
  return {
    key,
    session,
    label: sessionLabel(session),
    state: entry?.state ?? null,
    waitMs: entry ? Math.max(0, now - entry.since) : null,
    ask: permission ? (permission.target ? `${permission.tool}: ${permission.target}` : permission.tool) : null,
    action: !live ? 'resume' : entry!.state === 'permission' ? 'permission' : entry!.state === 'waiting' ? 'reply' : 'open',
    live,
  }
}

// a session's name as a title: "fix-login" reads "Fix login", a ticket keeps its id
export function phoneTitle(s: CWSession): string {
  if ((s.type === 'task' || s.type === 'loop') && s.task) return taskTitle(s.task)
  return s.type === 'review' ? `Review of #${s.pr}` : sessionLabel(s)
}

// the console's state for a live entry; asks: its last message, or the open menu, is a question
export function viewState(entry: SessionStateEntry | undefined, asks = false): ViewState {
  if (!entry || entry.state === 'idle') return 'idle'
  if (entry.state === 'exited') return entry.exitCode ? 'error' : 'idle'
  if (entry.state === 'permission') return asks || entry.permission?.tool === 'AskUserQuestion' ? 'question' : 'permission'
  if (entry.state === 'waiting') return asks ? 'question' : 'unread'
  return entry.state
}

const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString()

// the list: what needs you (the lane's order), what works, then what was opened today and rests, newest first
export function phoneSections(spaces: CWSession[], states: States, now: number): { needs: PhoneCard[]; working: PhoneCard[]; idleToday: PhoneCard[] } {
  const needSessions = laneSessions(spaces, states)
  const taken = new Set(needSessions.map(sessionKey))
  const working = spaces.filter(s => !taken.has(sessionKey(s)) && states[sessionKey(s)]?.state === 'working')
  for (const s of working) taken.add(sessionKey(s))
  const idleToday = spaces
    .filter(s => !taken.has(sessionKey(s)) && s.status !== 'done')
    .map(s => ({ s, opened: Date.parse(s.last_opened) }))
    .filter(({ opened }) => Number.isFinite(opened) && sameDay(opened, now))
    .sort((a, b) => b.opened - a.opened)
    .slice(0, IDLE_TODAY_MAX)
    .map(({ s }) => s)
  const card = (s: CWSession) => cardOf(s, states, now)
  return { needs: needSessions.map(card), working: working.map(card), idleToday: idleToday.map(card) }
}

// every open task below the sections above, last opened first, for picking an old one back up; a query keeps
// those whose name, project or folder hold every word of it (case and accents ignored)
const fold = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

export function allTasks(spaces: CWSession[], states: States, now: number, query: string): PhoneCard[] {
  const { needs, working } = phoneSections(spaces, states, now)
  const above = new Set([...needs, ...working].map(c => c.key))
  const words = fold(query).split(/\s+/).filter(Boolean)
  return spaces
    .filter(s => s.status !== 'done' && !above.has(sessionKey(s)))
    .filter(s => {
      if (words.length === 0) return true
      const hay = fold([sessionLabel(s), s.task, s.project, s.sessionDir].join(' '))
      return words.every(w => hay.includes(w))
    })
    .map(s => ({ s, opened: Date.parse(s.last_opened) }))
    .sort((a, b) => (Number.isFinite(b.opened) ? b.opened : 0) - (Number.isFinite(a.opened) ? a.opened : 0))
    .map(({ s }) => cardOf(s, states, now))
}

// how long ago, for a list that runs back weeks: like shortWait under a day, whole days after
export function ageText(ms: number): string {
  const days = Math.floor(ms / (24 * 60 * 60_000))
  return days >= 1 ? `${days} d` : shortWait(ms).replace(/ \d+ m$/, '')
}

// a glance's worth of time: seconds under a minute, whole minutes under an hour
export function shortWait(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  if (s < 60) return `${s} s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m} m`
  const h = Math.floor(m / 60), rest = m % 60
  return rest ? `${h} h ${rest} m` : `${h} h`
}

/* ── The header's awake line, from /api/phone/me ── */

export interface PhoneMe {
  device: { id: string; name: string; createdAt: number; lastSeen: number } | null
  // running: sessions working now, as the Mac counts them
  keepAwake: { enabled: boolean; mode?: 'sessions' | 'always'; batteryWhileWorking?: boolean; onPower: boolean | null; holding: boolean; until: number | null; reason: string | null; running?: number }
}

// whether the Mac stays up and why; nothing while keep-awake is off or unknown
export function awakeLine(me: PhoneMe | null, spaces: CWSession[], workingCount: number, now: number): string | null {
  const k = me?.keepAwake
  if (!k?.enabled) return null
  const running = k.running ?? workingCount
  if (k.onPower === false) return k.batteryWhileWorking && running > 0 ? `on battery · awake while ${running} run` : 'on battery · will sleep'
  if (k.mode === 'always') return 'on power · always awake'
  if (k.holding && running > 0) return `on power · awake while ${running} run`
  if (k.holding && k.reason) {
    const held = spaces.find(s => sessionKey(s) === k.reason)
    const name = held ? sessionLabel(held) : k.reason.slice(k.reason.indexOf('::') + 2)
    return k.until ? `awake ${shortWait(k.until - now)} more for ${name}` : `awake while ${name} waits on you`
  }
  return k.onPower ? 'on power · will sleep when idle' : null
}

/* ── Starting from the phone ── */

const MISSING_REASON: Record<VoiceMissing, string> = {
  project: 'it needs a project: say “en <project>”',
  task: 'it needs a ticket, a PR or what to do',
  loop: 'a loop needs its prompt and interval, set in New task',
}

// what the spoken or typed start posts through quickStart, or why only the Mac's New task can start it
export function phoneStartFrom(cmd: VoiceCommand, projects: ProjectMap, accounts: string[] = []): QuickStart | { finishOnMac: string } {
  const missing = missingFor(cmd)
  if (missing.length) return { finishOnMac: MISSING_REASON[missing[0]] }
  // "with what I copied" means the Mac's clipboard, which the phone cannot read
  if (cmd.clipboard) return { finishOnMac: 'the phone cannot read what was copied' }
  const project = cmd.project && projects[cmd.project] ? cmd.project : ''
  if (cmd.project && !project) return { finishOnMac: `${cmd.project} is not a CW project` }
  const said = cmd.account && accounts.includes(cmd.account) ? cmd.account : undefined
  const account = said || (project ? projects[project].account : '') || (cmd.type === 'general' ? accounts[0] ?? '' : '')
  if (!account) return { finishOnMac: 'no account to run it on' }
  return {
    type: cmd.type,
    project,
    account,
    value: cmd.task ?? '',
    projects,
    ...(cmd.harness ? { harness: cmd.harness } : {}),
    ...(cmd.model ? { model: cmd.model } : {}),
    ...(cmd.description ? { description: cmd.description } : {}),
  }
}

// what the bottom of a session's page offers: a reply box (Claude Code with a terminal), Resume (no terminal), or nothing to type into
export function composerMode(card: PhoneCard, harness: string | undefined): 'reply' | 'resume' | 'readonly' {
  if ((harness ?? 'claude') !== 'claude') return 'readonly'
  return card.live ? 'reply' : 'resume'
}

/* ── Blocked by a tool ── */

// what may keep a waiting session from doing what it was asked: tools turned off for it, and claude.ai
// connectors that need signing in again; null when there is nothing to fix
export function toolBlock(tools: ToolsInfo | null, mcps: SessionMcps | null): { off: string[]; needsSignIn: string[] } | null {
  if (!tools) return null
  const disabled = new Set(mcps?.disabledMcps ?? [])
  const off = loadedMcps(tools).filter(m => disabled.has(m.prefix)).map(m => m.name)
  const needsSignIn = (tools.claudeAi?.connectors ?? []).filter(c => c.status === 'needs_auth').map(c => c.name)
  return off.length || needsSignIn.length ? { off, needsSignIn } : null
}

// one line for a card or the conversation: "Linear is off for this session · Notion needs sign-in"
export function blockText(block: { off: string[]; needsSignIn: string[] }): string {
  const parts: string[] = []
  if (block.off.length) parts.push(`${block.off.join(', ')} ${block.off.length === 1 ? 'is' : 'are'} off for this session`)
  if (block.needsSignIn.length) parts.push(`${block.needsSignIn.join(', ')} ${block.needsSignIn.length === 1 ? 'needs' : 'need'} sign-in`)
  return parts.join(' · ')
}

/* ── Push notifications ── */

export type PushState = 'unsupported' | 'needs-install' | 'ask' | 'blocked' | 'on'

// whether the header offers to turn notifications on: Chrome on Android can subscribe from the page,
// an iPhone only from Orky added to the Home Screen
export function pushState(env: { supported: boolean; standalone: boolean; ios: boolean; permission: NotificationPermission; subscribed: boolean }): PushState {
  if (env.ios && !env.standalone) return 'needs-install'
  if (!env.supported) return 'unsupported'
  if (env.permission === 'denied') return 'blocked'
  return env.permission === 'granted' && env.subscribed ? 'on' : 'ask'
}

/* ── The open prompt ── */

export type PermissionView =
  | { kind: 'loading' }
  | { kind: 'answer'; answers: PromptAnswer[] }
  // typed: the menu also has "Type something else", which only the Mac can answer
  | { kind: 'menu'; question: string; options: MenuOption[]; typed: boolean }
  | { kind: 'elsewhere' }

// what a permission card offers: the answers an Allow/Deny prompt has, a menu's options, or, for what the
// phone cannot answer (checkboxes, a prompt it does not read), a pointer to the Mac
export function permissionView(info: PromptInfo | undefined): PermissionView {
  if (!info) return { kind: 'loading' }
  if (info.prompt && info.answers.length) return { kind: 'answer', answers: info.answers }
  const menu = info.menu
  if (!menu || menu.multi) return { kind: 'elsewhere' }
  const options = menu.options.filter(o => !o.typed)
  if (!options.length) return { kind: 'elsewhere' }
  return { kind: 'menu', question: menu.question, options, typed: options.length < menu.options.length }
}

/* ── The visible part of the screen ── */

// what the keyboard leaves of the page; null while nothing covers it or the page is zoomed in
export function visibleArea(pageHeight: number, view: { height: number; offsetTop: number; scale: number }): { height: number; top: number } | null {
  if (view.scale > 1.01 || pageHeight - view.height < 120) return null
  return { height: Math.round(view.height), top: Math.round(view.offsetTop) }
}
