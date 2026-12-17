import { describe, expect, it } from 'vitest'
import type { CWSession, SessionState, SessionStateEntry, TaskReviewState } from '@forge-dev/core'
import { commentSessions, docTitle, formatWait, isTypingTarget, laneSessions, rowVerb, shortcutBlocked, stateCounts, unlistedSessions } from './lane.js'

const s = (project: string, sessionDir: string) => ({ project, sessionDir, type: 'task' } as CWSession)
const e = (state: SessionState, since: number, exitCode?: number) =>
  ({ state, since, confidence: 1, source: 'hook', exitCode } as SessionStateEntry)

const a = s('api', 'a'), b = s('api', 'b'), c = s('web', 'c'), d = s('web', 'd')

describe('lane', () => {
  it('holds need-you sessions oldest first', () => {
    const st = { 'api::a': e('waiting', 30), 'api::b': e('permission', 10), 'web::c': e('working', 5), 'web::d': e('exited', 20, 1) }
    expect(laneSessions([a, b, c, d], st).map(x => x.sessionDir)).toEqual(['b', 'd', 'a'])
  })

  it('breaks ties by key and filters by project', () => {
    const st = { 'api::b': e('waiting', 10), 'api::a': e('waiting', 10), 'web::d': e('error', 10) }
    expect(laneSessions([b, a, d], st).map(x => x.sessionDir)).toEqual(['a', 'b', 'd'])
    expect(laneSessions([b, a, d], st, 'web').map(x => x.sessionDir)).toEqual(['d'])
  })
})

describe('commentSessions', () => {
  it('holds sessions with unread comments that do not need the user, most first, open or not', () => {
    const st = { 'api::a': e('waiting', 30), 'web::c': e('working', 5) }
    const counts = { 'api::a': 2, 'api::b': 1, 'web::c': 3, 'web::d': 0 }
    expect(commentSessions([a, b, c, d], st, counts).map(x => x.sessionDir)).toEqual(['c', 'b'])
    expect(commentSessions([a, b, c, d], st, counts, 'api').map(x => x.sessionDir)).toEqual(['b'])
  })
})

describe('lane under an unmatched project filter', () => {
  it('is empty while the counters stay the same', () => {
    const spaces = [a, b, c, d]
    const st = { 'api::a': e('waiting', 30), 'api::b': e('permission', 10), 'web::c': e('working', 5), 'web::d': e('exited', 20, 1) }
    const before = stateCounts(spaces, st)
    expect(laneSessions(spaces, st, 'nope')).toEqual([])
    expect(stateCounts(spaces, st)).toEqual(before)
    expect(before).toEqual({ need: 3, working: 1, idle: 0 })
  })
})

describe('unlistedSessions', () => {
  it('names the live sessions the list does not hold, sorted', () => {
    const st = { 'web::z': e('working', 1), 'api::a': e('waiting', 2), 'api::new': e('waiting', 3) }
    expect(unlistedSessions([a, b], st)).toEqual(['api::new', 'web::z'])
  })

  it('is empty when the list holds every live session', () => {
    expect(unlistedSessions([a, b], { 'api::a': e('working', 1) })).toEqual([])
  })
})

describe('stateCounts', () => {
  it('counts need, working and idle', () => {
    const st = { 'api::a': e('waiting', 1), 'api::b': e('working', 1), 'web::c': e('exited', 1, 0) }
    expect(stateCounts([a, b, c, d], st)).toEqual({ need: 1, working: 1, idle: 2 })
  })

  it('missing entries count as idle and never need you', () => {
    expect(stateCounts([s('api', 'x')], {})).toEqual({ need: 0, working: 0, idle: 1 })
  })
})

describe('rowVerb', () => {
  it('follows the state', () => {
    expect(rowVerb(e('permission', 0))).toEqual({ label: 'Open' })
    expect(rowVerb(e('waiting', 0))).toEqual({ label: 'Reply' })
    expect(rowVerb(e('error', 0))).toEqual({ label: 'Open' })
    expect(rowVerb(e('exited', 0, 2))).toEqual({ label: 'Open' })
    expect(rowVerb(e('working', 0))).toEqual({ label: 'Open' })
    expect(rowVerb(e('idle', 0))).toEqual({ label: 'Resume' })
    expect(rowVerb(undefined)).toEqual({ label: 'Resume' })
  })

  it('closes a task whose pull request is merged', () => {
    const merged = { pr: { status: 'found', state: 'MERGED' } } as TaskReviewState
    const open = { pr: { status: 'found', state: 'OPEN' } } as TaskReviewState
    expect(rowVerb(e('exited', 0, 0), merged)).toEqual({ label: 'Close' })
    expect(rowVerb(undefined, merged)).toEqual({ label: 'Close' })
    expect(rowVerb(undefined, open)).toEqual({ label: 'Resume' })
  })
})

describe('formatWait', () => {
  it('formats waits', () => {
    expect(formatWait(14_000)).toBe('14 s')
    expect(formatWait(134_000)).toBe('2 m 14 s')
    expect(formatWait(3_840_000)).toBe('1 h 4 m')
  })
})

describe('docTitle', () => {
  it('titles the tab', () => {
    expect(docTitle(3)).toBe('3 need you · Orky')
    expect(docTitle(0)).toBe('Orky')
  })
})

describe('isTypingTarget', () => {
  const el = (over: Record<string, unknown>) =>
    ({ tagName: 'DIV', isContentEditable: false, closest: () => null, ...over }) as unknown as EventTarget

  it('knows when the user is typing', () => {
    expect(isTypingTarget(el({ tagName: 'INPUT' }))).toBe(true)
    expect(isTypingTarget(el({ tagName: 'TEXTAREA' }))).toBe(true)
    expect(isTypingTarget(el({ tagName: 'SELECT' }))).toBe(true)
    expect(isTypingTarget(el({ isContentEditable: true }))).toBe(true)
    expect(isTypingTarget(el({ closest: (sel: string) => (sel === '.xterm' ? {} : null) }))).toBe(true)
    expect(isTypingTarget(el({ tagName: 'BUTTON' }))).toBe(false)
    expect(isTypingTarget(null)).toBe(false)
  })
})

describe('shortcutBlocked', () => {
  const key = (over: Record<string, unknown>) =>
    ({ defaultPrevented: false, metaKey: false, ctrlKey: false, altKey: false, target: null, ...over }) as unknown as KeyboardEvent

  it('blocks handled, modified and typed keys', () => {
    expect(shortcutBlocked(key({}))).toBe(false)
    expect(shortcutBlocked(key({ defaultPrevented: true }))).toBe(true)
    expect(shortcutBlocked(key({ metaKey: true }))).toBe(true)
    expect(shortcutBlocked(key({ ctrlKey: true }))).toBe(true)
    expect(shortcutBlocked(key({ altKey: true }))).toBe(true)
    expect(shortcutBlocked(key({ target: { tagName: 'INPUT', closest: () => null } }))).toBe(true)
  })
})
