import type { CWDoctor, CWDoctorCell, CWSession, SessionState, SessionStateEntry, UsageWindow } from '@forge-dev/core'
import type { UsageBar } from '@forge-dev/ui'
import type { JSX } from 'preact'
import { windowPace } from './limits.js'

// avatar gradients, cycled per account
const AVATAR_PAIRS: Array<[string, string]> = [['--orange', '--red'], ['--green', '--teal'], ['--blue', '--purple'], ['--teal', '--blue']]
export const avatarPair = (index: number): [string, string] => AVATAR_PAIRS[index % AVATAR_PAIRS.length]

/* ── Type visual config ── */

export const soft = (token: string, pct?: number): string =>
  `color-mix(in srgb, var(${token}) ${pct != null ? `${pct}%` : 'var(--tint)'}, transparent)`

// text colour for a hue token: its AA ink where one exists, else the token itself
export const inkOf = (token: string): string => `var(${token}-ink, var(${token}))`

// the selected row of a nav list: a lit card with a faint ring
export const navOn = { background: 'var(--card-2)', boxShadow: 'var(--lit), 0 0 0 1px var(--ring)' }

// a page's card and its inline notice
export const pageCard = { borderRadius: 'var(--r-lg)', background: 'var(--card)', boxShadow: 'var(--shadow-card)' }
export const pageNote = { padding: '10px 14px', borderRadius: 'var(--r-md)', fontSize: '12.5px' }

// kioku brain tiers and page kinds, one token each
const TIER_TOKEN: Record<string, string> = { personal: '--blue', project: '--green', client: '--green', team: '--purple' }
export const tierToken = (tier?: string): string => TIER_TOKEN[tier ?? ''] ?? '--ink-2'
const KIND_TOKEN: Record<string, string> = { decision: '--purple', context: '--teal', playbook: '--green', memory: '--orange', instinct: '--red', rule: '--blue', skill: '--ink-2' }
export const kindToken = (kind: string): string => KIND_TOKEN[kind] ?? '--ink-3'

// the pages Forge's form writes, with the sections kioku requires of each; context is free text
export const PAGE_TYPES: Array<{ id: string; label: string; sections: string[] }> = [
  { id: 'memory', label: 'Memory', sections: ['What happened', 'Lesson', 'Rule of thumb'] },
  { id: 'decision', label: 'Decision', sections: ['Decision', 'Why', 'Consequences'] },
  { id: 'playbook', label: 'Playbook', sections: ['When', 'Steps'] },
  { id: 'instinct', label: 'Instinct', sections: ['When', 'Do', 'Evidence'] },
  { id: 'rule', label: 'Rule', sections: ['Rule', 'Why'] },
  { id: 'context', label: 'Context', sections: [] },
]

export interface TypeStyle {
  label: string
  glyph: string
  icon: string
  token: string
  ink: string
  solid: string
  on: string
  // --t, --to and --ti, which .tblk, .tchip, .type-chip and .start-card read
  vars: JSX.CSSProperties
}

// each type owns a hue: solid for its block, a tint for quiet places, ink for text on a tint
const typeStyle = (label: string, glyph: string, icon: string, name: string): TypeStyle => {
  const token = `--type-${name}`
  const solid = `var(${token})`, on = `var(${token}-on)`, ink = inkOf(token)
  return { label, glyph, icon, token, ink, solid, on, vars: { '--t': solid, '--to': on, '--ti': ink } as JSX.CSSProperties }
}

export const TYPE_STYLES: Record<string, TypeStyle> = {
  task: typeStyle('Dev', 'D', 'i-lucide-code-xml', 'task'),
  review: typeStyle('Review', 'R', 'i-lucide-eye', 'review'),
  loop: typeStyle('Loop', 'L', 'i-lucide-repeat', 'loop'),
  general: typeStyle('General', 'G', 'i-lucide-text', 'general'),
}

const OTHER_TYPES: Record<string, TypeStyle> = {
  create: typeStyle('Create', 'C', 'i-lucide-sparkles', 'create'),
  login: typeStyle('Login', 'A', 'i-lucide-key-round', 'general'),
}

export const getTypeStyle = (type: string): TypeStyle =>
  TYPE_STYLES[type] ?? OTHER_TYPES[type] ?? TYPE_STYLES.task

/* ── Quick-launch types ── */

export type QuickType = 'dev' | 'review' | 'loop' | 'general'

// each quick type and the session type it starts
export const QUICK_TYPES: Array<{ key: QuickType; sessionType: CWSession['type'] }> = [
  { key: 'dev', sessionType: 'task' },
  { key: 'review', sessionType: 'review' },
  { key: 'loop', sessionType: 'loop' },
  { key: 'general', sessionType: 'general' },
]

export const quickLabel = (key: QuickType): string => TYPE_STYLES[QUICK_TYPES.find(t => t.key === key)?.sessionType ?? 'task'].label

export const sessionTypeOf = (key: QuickType): CWSession['type'] => QUICK_TYPES.find(t => t.key === key)?.sessionType ?? 'task'

/* ── Session states ── */

export type DotShape = 'solid' | 'ring' | 'diamond' | 'cross' | 'hollow' | 'exit'

export interface StateStyle { label: string; token: string; attention: boolean; shape: DotShape }

// what a live terminal is doing; attention states are the ones that notify
export const STATE_STYLES: Record<SessionState, StateStyle> = {
  working: { label: 'Working', token: '--state-work', attention: false, shape: 'solid' },
  waiting: { label: 'Waiting for you', token: '--state-wait', attention: true, shape: 'ring' },
  permission: { label: 'Needs approval', token: '--state-perm', attention: true, shape: 'diamond' },
  error: { label: 'Stopped on an error', token: '--state-err', attention: true, shape: 'cross' },
  exited: { label: 'Exited', token: '--state-idle', attention: false, shape: 'exit' },
  idle: { label: 'Idle', token: '--state-idle', attention: false, shape: 'hollow' },
}

// a crash is worth a look, a clean exit is not
export const needsYou = (entry: SessionStateEntry | undefined): boolean =>
  Boolean(entry && (STATE_STYLES[entry.state].attention || (entry.state === 'exited' && (entry.exitCode ?? 0) !== 0)))

export const stateLabel = (entry: SessionStateEntry): string =>
  entry.state === 'exited' && entry.exitCode ? `Exited with code ${entry.exitCode}` : STATE_STYLES[entry.state].label

export const stateToken = (entry: SessionStateEntry): string =>
  entry.state === 'exited' && entry.exitCode ? '--state-err' : STATE_STYLES[entry.state].token

// the dot's shape, so state does not rest on hue alone; a crash reads like an error
export const stateShape = (entry: SessionStateEntry): DotShape =>
  entry.state === 'exited' && entry.exitCode ? 'cross' : STATE_STYLES[entry.state].shape

/* ── Shared helpers ── */

export const sessionKey = (s: CWSession) =>
  s.sessionDir ? `${s.project}::${s.sessionDir}` : `${s.project}::${s.task ?? s.pr}`

// a general session outside any project carries CW's placeholder project name
export const projectOf = (s: Pick<CWSession, 'project'>): string => s.project === '__general' ? '' : s.project

// a stable identity hue per project name, so the sidebar, rows and detail agree
export const projectToken = (name: string): string => {
  let h = 0
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return `--project-${(h % 6) + 1}`
}

export const projectHue = (name: string): string => `var(${projectToken(name)})`

export const sessionDirOf = (s: CWSession): string =>
  s.sessionDir ?? (s.type === 'review' ? `review-pr-${s.pr}` : s.type === 'loop' ? `loop-${s.task}` : `task-${s.task}`)

export const sessionLabel = (s: CWSession) =>
  s.type === 'review' ? `PR #${s.pr}`
  // a general session without a name reads by what it was first asked, so several stay apart
  : s.type === 'general' ? (s.task ?? s.firstPrompt ?? `General (${s.account})`)
  : s.type === 'create' ? `Create: ${s.task ?? 'project'}`
  : s.type === 'loop' ? `Loop: ${s.task ?? 'loop'}`
  : s.type === 'login' ? `Login: ${s.account} · ${getHarnessStyle(s.harness).label}`
  : (s.task ?? 'unknown')

const TICKET_SOURCES: Record<string, string> = { linear: 'Linear', notion: 'Notion' }

// the ticket a task was started from, when CW recorded its URL
export const ticketLink = (s: CWSession): { label: string; url: string } | null => {
  const label = s.source ? TICKET_SOURCES[s.source] : undefined
  return label && s.source_url?.startsWith('https://') ? { label, url: s.source_url } : null
}

// a short ticket name for rows and cards: the Linear id when the URL carries one, else the source
export const ticketId = (s: CWSession): string | null => {
  const ticket = ticketLink(s)
  if (!ticket) return null
  return ticket.url.match(/linear\.app\/[^/]+\/issue\/([A-Za-z][A-Za-z0-9]*-\d+)/)?.[1]?.toUpperCase() ?? ticket.label
}

// compact form for fixed-width columns
export const shortAgo = (date: string): string => {
  const minutes = Math.floor((Date.now() - new Date(date).getTime()) / 60000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h`
  const days = Math.floor(hours / 24)
  return days < 30 ? `${days}d` : `${Math.floor(days / 30)}mo`
}

/* ── Harness visual config ── */

export interface HarnessStyle {
  label: string
  color: string
  ink: string
  bg: string
}

const harnessStyle = (label: string, name: string): HarnessStyle =>
  ({ label, color: `var(--forge-harness-${name})`, ink: inkOf(`--forge-harness-${name}`), bg: soft(`--forge-harness-${name}`) })

export const HARNESS_STYLES: Record<string, HarnessStyle> = {
  claude: harnessStyle('Claude Code', 'claude'),
  codex: harnessStyle('Codex', 'codex'),
  pi: harnessStyle('Pi', 'pi'),
  opencode: harnessStyle('OpenCode', 'opencode'),
}

export const getHarnessStyle = (harness?: string): HarnessStyle =>
  HARNESS_STYLES[harness ?? 'claude'] ?? { label: harness ?? 'claude', color: 'var(--ink-3)', ink: 'var(--ink-2)', bg: 'var(--elev)' }

export const harnessLabel = (s: Pick<CWSession, 'harness' | 'provider' | 'model'>): string => {
  const label = getHarnessStyle(s.harness).label
  return s.provider && s.provider !== 'native' ? `${label} · ${s.model || s.provider}` : label
}

// Same order CW uses for a new work, review, loop or create session
export const resolveHarness = (
  project: string | undefined,
  account: string,
  projects: Record<string, { harness?: string }>,
  doctor: CWDoctor,
): string =>
  (project ? projects[project]?.harness : undefined)
  ?? doctor.accounts.find(a => a.name === account)?.default_harness
  ?? 'claude'

export const findCell = (doctor: CWDoctor, account: string, harness: string): CWDoctorCell | undefined =>
  doctor.accounts.find(a => a.name === account)?.harnesses.find(h => h.harness === harness)

// Mirrors ACCOUNT_NAME_RE in @forge-dev/core, which the console does not import at runtime
export const ACCOUNT_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/

const RESET_FORMAT = new Intl.DateTimeFormat(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' })

// a countdown while the window is close, a weekday once it is far enough away to be useless as one
export const formatReset = (iso: string | null, now = Date.now()): string | null => {
  if (!iso) return null
  const at = new Date(iso).getTime()
  if (!Number.isFinite(at)) return null
  const minutes = Math.round((at - now) / 60_000)
  if (minutes <= 0) return 'resets now'
  if (minutes < 60) return `resets in ${minutes} m`
  const hours = Math.floor(minutes / 60)
  // the reset instant jitters by fractions of a second, so a whole hour can arrive as 15:59:59.9
  if (hours >= 24) return `resets ${RESET_FORMAT.format(Math.round(at / 60_000) * 60_000)}`
  const rest = minutes % 60
  return `resets in ${hours} h${rest ? ` ${rest} m` : ''}`
}

export const usageBars = (windows: UsageWindow[], now = Date.now()): UsageBar[] =>
  windows.map(w => ({ label: w.label, percent: w.percent, severity: w.severity, scope: w.scope, reset: formatReset(w.resetsAt), pace: windowPace(w, now)?.elapsed }))
