import { describe, expect, it } from 'vitest'
import type { SourceStatus, StoredUpdate } from '@forge-dev/core'
import { avatarHue, risenCounts, figureTone, groupUpdates, initials, lastChecked, sourceFacts, sourceProblem, summaryLine } from './updates.js'

const item = (id: string, at: string, state: StoredUpdate['state']): StoredUpdate => ({ id, source: 'linear', where: 'ABC-1', author: 'Ana', body: 'b', at, url: null, state })
const status = (over: Partial<SourceStatus>): SourceStatus => ({
  key: 'linear:ABC-1', source: 'linear', where: 'ABC-1', url: 'u', ref: 'ABC-1', state: 'ok', detail: null, checkedAt: null, failures: 0, baselined: true, ...over,
})

describe('groupUpdates', () => {
  it('splits new ones from the rest, both newest first', () => {
    const groups = groupUpdates({ sources: [], items: [item('d', '2026-12-16T04:00:00Z', 'history'), item('a', '2026-12-16T03:00:00Z', 'new'), item('c', '2026-12-16T02:00:00Z', 'seen'), item('b', '2026-12-16T01:00:00Z', 'new')] })
    expect(groups.fresh.map(i => i.id)).toEqual(['a', 'b'])
    expect(groups.earlier.map(i => i.id)).toEqual(['d', 'c'])
    expect(groupUpdates(null)).toEqual({ fresh: [], earlier: [] })
  })
})

describe('sourceProblem', () => {
  it('names the source and passes the server\'s reason on', () => {
    expect(sourceProblem(status({}))).toBeNull()
    expect(sourceProblem(status({ state: 'no_connector', detail: 'This account has no Linear connector on claude.ai' }))).toBe('Linear ABC-1: This account has no Linear connector on claude.ai')
    expect(sourceProblem(status({ source: 'github', where: 'PR #7', state: 'error', detail: 'gh is not installed' }))).toBe('GitHub PR #7: gh is not installed')
  })
})

describe('lastChecked', () => {
  it('takes the latest read of any source', () => {
    expect(lastChecked({ sources: [status({ checkedAt: '2026-12-16T01:00:00Z' }), status({ checkedAt: '2026-12-16T02:00:00Z' }), status({})], items: [] })).toBe('2026-12-16T02:00:00Z')
    expect(lastChecked(null)).toBeNull()
  })
})

describe('sourceFacts', () => {
  it('counts each source\'s unseen and read comments and its newest time', () => {
    const pr = status({ key: 'github:a/b#7', source: 'github', where: 'PR #7' })
    const view = { sources: [status({}), pr], items: [item('a', '2026-12-16T03:00:00Z', 'new'), item('b', '2026-12-16T01:00:00Z', 'history')] }
    expect(sourceFacts(view).map(f => [f.unseen, f.total, f.lastAt])).toEqual([[1, 2, '2026-12-16T03:00:00Z'], [0, 0, null]])
    const edited = { ...view, items: [...view.items, { ...item('e', '2026-12-16T05:00:00Z', 'new'), kind: 'edit' as const }] }
    expect(sourceFacts(edited).map(f => [f.unseen, f.total, f.lastAt])[0]).toEqual([2, 2, '2026-12-16T03:00:00Z'])
  })
})

describe('figureTone and summaryLine', () => {
  it('is amber while something is unseen, then red for a broken source, else quiet', () => {
    const broken = status({ state: 'needs_auth', detail: 'Reconnect it in claude.ai.' })
    expect(figureTone({ sources: [broken], items: [item('a', 'x', 'new')] })).toBe('new')
    expect(figureTone({ sources: [broken], items: [] })).toBe('err')
    expect(figureTone({ sources: [status({})], items: [] })).toBe('quiet')
    expect(summaryLine({ sources: [broken], items: [] })).toEqual({ lead: "Linear can't be read.", rest: ' Reconnect it in claude.ai.' })
    expect(summaryLine({ sources: [status({}), status({})], items: [] })).toEqual({ lead: 'Nothing new', rest: ' on 2 sources' })
  })

  it('names the first author and counts the others', () => {
    const a = { ...item('a', '3', 'new'), author: 'Marta Ruiz' }
    const b = { ...item('b', '2', 'new'), author: 'dleon' }
    const c = { ...item('c', '1', 'new'), author: 'ci-bot' }
    expect(summaryLine({ sources: [], items: [a, b, c] })).toEqual({ lead: '3 new', rest: ' from Marta Ruiz and 2 others' })
    expect(summaryLine({ sources: [], items: [a] })).toEqual({ lead: '1 new', rest: ' from Marta Ruiz' })
    expect(summaryLine({ sources: [], items: [{ ...a, kind: 'edit', author: 'Description' }, { ...b, kind: 'status', author: 'Status' }] }))
      .toEqual({ lead: '2 new', rest: ' changes on the ticket' })
  })
})

describe('avatars', () => {
  it('gives initials and a steady hue', () => {
    expect(initials('Marta Ruiz')).toBe('MR')
    expect(initials('github-actions[bot]')).toBe('GA')
    expect(avatarHue('dleon')).toBe(avatarHue('dleon'))
  })
})

describe('risenCounts', () => {
  it('names only sessions whose count went up', () => {
    expect(risenCounts({ a: 1, b: 2 }, { a: 1, b: 3, c: 1 })).toEqual([['b', 3], ['c', 1]])
    expect(risenCounts({ a: 2 }, { a: 1 })).toEqual([])
  })
})
