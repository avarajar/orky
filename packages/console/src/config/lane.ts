import type { CWSession, SessionStateEntry, TaskReviewState } from '@forge-dev/core'
import { needsYou, projectOf, sessionKey } from './types.js'

type States = Record<string, SessionStateEntry>

// sessions that need the user, longest wait first, optionally within one project
export function laneSessions(spaces: CWSession[], states: States, project?: string | null): CWSession[] {
  return spaces
    .filter(s => needsYou(states[sessionKey(s)]) && (project == null || projectOf(s) === project))
    .map(session => ({ session, key: sessionKey(session), since: states[sessionKey(session)]!.since }))
    .sort((x, y) => (x.since - y.since) || (x.key < y.key ? -1 : x.key > y.key ? 1 : 0))
    .map(d => d.session)
}

// sessions with unread comments on their ticket or pull requests that do not already need the user, most first
export function commentSessions(spaces: CWSession[], states: States, counts: Record<string, number>, project?: string | null): CWSession[] {
  return spaces
    .filter(s => (counts[sessionKey(s)] ?? 0) > 0 && !needsYou(states[sessionKey(s)]) && (project == null || projectOf(s) === project))
    .sort((x, y) => (counts[sessionKey(y)] ?? 0) - (counts[sessionKey(x)] ?? 0) || (sessionKey(x) < sessionKey(y) ? -1 : 1))
}

// live terminals the session list does not hold yet: started from the phone, a module or another tab
export function unlistedSessions(spaces: CWSession[], states: States): string[] {
  const listed = new Set(spaces.map(sessionKey))
  return Object.keys(states).filter(k => !listed.has(k)).sort()
}

export function stateCounts(spaces: CWSession[], states: States): { need: number; working: number; idle: number } {
  const counts = { need: 0, working: 0, idle: 0 }
  for (const s of spaces) {
    const entry = states[sessionKey(s)]
    if (needsYou(entry)) counts.need++
    else if (entry?.state === 'working') counts.working++
    else counts.idle++
  }
  return counts
}

// the one action a row offers, by what the session is doing
export function rowVerb(entry: SessionStateEntry | undefined, review?: TaskReviewState | null): { label: string } {
  if (entry?.state === 'permission') return { label: 'Open' }
  if (entry?.state === 'waiting') return { label: 'Reply' }
  if (entry && (entry.state === 'error' || entry.state === 'working' || (entry.state === 'exited' && (entry.exitCode ?? 0) !== 0))) {
    return { label: 'Open' }
  }
  if (review?.pr.status === 'found' && review.pr.state === 'MERGED') return { label: 'Close' }
  return { label: 'Resume' }
}

export function formatWait(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  if (h > 0) return `${h} h ${m} m`
  if (m > 0) return `${m} m ${total % 60} s`
  return `${total} s`
}

export const docTitle = (need: number): string => (need > 0 ? `${need} need you · Orky` : 'Orky')

// keys typed here belong to the field or terminal, not to shortcuts
export function isTypingTarget(el: EventTarget | null): boolean {
  const node = el as Partial<Element> | null
  if (!node) return false
  const tag = node.tagName?.toUpperCase()
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  if ((node as { isContentEditable?: boolean }).isContentEditable) return true
  return Boolean(node.closest?.('.xterm'))
}

// a key press the shortcuts leave alone: handled, modified or typed into a field
export const shortcutBlocked = (e: KeyboardEvent): boolean =>
  e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)
