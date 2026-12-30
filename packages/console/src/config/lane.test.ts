import { describe, expect, it } from 'vitest'
import type { CWSession, SessionState, SessionStateEntry } from '@forge-dev/core'
import { caretAtEdge, commentSessions, docTitle, isTypingTarget, laneSessions } from './lane.js'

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

describe('caretAtEdge', () => {
  it('is true only where the arrow would not move the caret', () => {
    expect(caretAtEdge('', 0, 0, 1)).toBe(true)
    expect(caretAtEdge('fix it', 6, 6, 1)).toBe(true)
    expect(caretAtEdge('fix it', 6, 6, -1)).toBe(false)
    expect(caretAtEdge('fix it', 0, 0, -1)).toBe(true)
    expect(caretAtEdge('fix it', 3, 3, 1)).toBe(false)
  })

  it('counts each line on its own and never drops a selection', () => {
    expect(caretAtEdge('one\ntwo', 4, 4, -1)).toBe(true)
    expect(caretAtEdge('one\ntwo', 3, 3, 1)).toBe(true)
    expect(caretAtEdge('one', 0, 3, 1)).toBe(false)
  })
})
