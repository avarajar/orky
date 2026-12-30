import { describe, expect, it } from 'vitest'
import type { FoundPullRequest, StoredUpdate, UpdatesView } from '@forge-dev/core'
import type { SessionFilters } from '../state/filters.js'
import type { Group, SessionView } from '../state/live.js'
import { doneToday, filterSessions, isNarrowed, newsOf, newsWords, rowSays } from './sessionList.js'

const NONE: SessionFilters = { query: '', state: 'all', project: '', account: '', kind: '', harness: '' }
const view = (id: string, more: Partial<SessionView> = {}): SessionView => ({
  id, cw: {}, dir: `task-${id}`, title: id, project: 'acorn', account: 'studio', kind: 'task', harness: 'claude', harnessName: 'Claude Code',
  says: '', ticket: '', branch: null, state: 'idle', at: 0, archived: false, live: false, fresh: 0, pr: null, prs: [], ...more,
}) as SessionView
const groupOf = (s: SessionView): Group => (s.state === 'permission' ? 'need' : s.state === 'working' ? 'work' : s.state === 'unread' ? 'ready' : 'quiet')

const all = [
  view('old', { at: 1 }),
  view('new', { at: 9, project: 'tidepool' }),
  view('asks', { at: 3, state: 'permission', harness: 'codex', harnessName: 'Codex' }),
  view('closed', { at: 5, archived: true, state: 'done' }),
]
const ids = (f: Partial<SessionFilters>, sort: 'project' | 'recent' = 'recent') => filterSessions(all, { ...NONE, ...f }, sort, groupOf).list.map(s => s.id)

describe('filterSessions', () => {
  it('lists open ones, or the done', () => {
    expect(ids({})).toEqual(['new', 'asks', 'old'])
    expect(ids({ state: 'done' })).toEqual(['closed'])
    expect(ids({ state: 'need' })).toEqual(['asks'])
  })
  it('puts quiet ones last by project', () => expect(ids({}, 'project')).toEqual(['asks', 'new', 'old']))
  it('needs every word and every filter', () => {
    expect(ids({ query: 'codex ask' })).toEqual(['asks'])
    expect(ids({ project: 'acorn', harness: 'claude' })).toEqual(['old'])
  })
  it('counts each state and each filter with the others applied', () => {
    const { states, facets } = filterSessions(all, { ...NONE, project: 'tidepool', kind: 'loop' }, 'recent', groupOf)
    expect(states).toEqual({ all: 0, need: 0, ready: 0, work: 0, quiet: 0, done: 0 })
    expect([...facets.kind]).toEqual([['task', 1], ['loop', 0]])
    expect(facets.project.get('tidepool')).toBe(0)
  })
  it('knows when it is narrowed', () => {
    expect(isNarrowed({ ...NONE, state: 'done' })).toBe(false)
    expect(isNarrowed({ ...NONE, query: ' ' })).toBe(false)
    expect(isNarrowed({ ...NONE, account: 'studio' })).toBe(true)
  })
})

describe('rowSays', () => {
  it('shows a review’s approval and a loop’s pace', () => {
    const pr = { state: 'OPEN', viewer: { author: false, approval: 'latest' }, headRefOid: 'a' } as unknown as FoundPullRequest
    expect(rowSays(view('r', { kind: 'review', pr, says: 'Paused' }), undefined)).toEqual({ tag: { label: 'Approved by you', token: '--green' }, says: 'Paused' })
    expect(rowSays(view('l', { kind: 'loop', cw: { loop_interval: '5m' } as SessionView['cw'], says: 'Paused' }), undefined)).toEqual({ tag: null, says: 'Every 5m. Paused' })
  })
})

describe('doneToday', () => {
  it('counts what closed since midnight', () => {
    const now = new Date(2026, 5, 10, 12)
    expect(doneToday([view('a', { archived: true, at: +new Date(2026, 5, 10, 1) }), view('b', { archived: true, at: +new Date(2026, 5, 9, 23) }), view('c', { at: +now })], now)).toBe(1)
  })
})

describe('news', () => {
  const update = (id: string, at: string, more: Partial<StoredUpdate> = {}): StoredUpdate =>
    ({ id, source: 'linear', where: 'ACO-12', author: 'Mara', body: '', at, url: null, state: 'new', ...more })
  it('lists new items latest first, and a line for a session not read yet', () => {
    const list = [view('a', { fresh: 2 }), view('b', { fresh: 3 }), view('c')]
    const views: Record<string, UpdatesView> = { a: { sources: [], items: [update('1', '2026-06-01T10:00:00Z'), update('2', '2026-06-02T10:00:00Z'), update('3', '2026-06-03T10:00:00Z', { state: 'seen' })] } }
    expect(newsOf(list, views).map(n => n.update?.id ?? n.s.id)).toEqual(['2', '1', 'b'])
  })
  it('says who did what and where', () => {
    const s = view('a', { fresh: 2 })
    expect(newsWords({ s, update: update('1', '', { kind: 'comment' }) })).toBe('Mara commented in ACO-12')
    expect(newsWords({ s, update: update('1', '', { kind: 'edit', author: 'Description' }) })).toBe('Description edited in ACO-12')
    expect(newsWords({ s, update: update('1', '', { kind: 'status', author: 'Status' }) })).toBe('Status changed in ACO-12')
    expect(newsWords({ s, update: null })).toBe('2 new updates on a')
  })
})
