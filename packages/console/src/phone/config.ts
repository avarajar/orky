import type { CWSession, SessionState, SessionStateEntry } from '@forge-dev/core'
import { laneSessions } from '../config/lane.js'
import { sessionKey, sessionLabel } from '../config/types.js'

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
  keepAwake: { enabled: boolean; onPower: boolean | null; holding: boolean; until: number | null; reason: string | null }
}

// whether the Mac stays up and why; nothing while keep-awake is off or unknown
export function awakeLine(me: PhoneMe | null, spaces: CWSession[], workingCount: number, now: number): string | null {
  const k = me?.keepAwake
  if (!k?.enabled) return null
  if (k.onPower === false) return 'on battery · will sleep'
  if (k.holding && workingCount > 0) return `on power · awake while ${workingCount} run`
  if (k.holding && k.until && k.reason) {
    const held = spaces.find(s => sessionKey(s) === k.reason)
    const name = held ? sessionLabel(held) : k.reason.slice(k.reason.indexOf('::') + 2)
    return `awake ${shortWait(k.until - now)} more for ${name}`
  }
  return k.onPower ? 'on power · will sleep when idle' : null
}
