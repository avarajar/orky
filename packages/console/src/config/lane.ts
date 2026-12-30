import type { CWSession, SessionStateEntry } from '@forge-dev/core'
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

// the caret has nothing left to cross that way on its line, so the arrow can mean something else
export function caretAtEdge(text: string, start: number, end: number, by: 1 | -1): boolean {
  if (start !== end) return false
  return by > 0 ? end === text.length || text[end] === '\n' : start === 0 || text[start - 1] === '\n'
}
