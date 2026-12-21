import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { AgentRunInput, ForgeContext, ModuleSettings, SessionInfo } from '@forge-dev/sdk'
import server from './server'
import { mergeIssues, NOTION_FETCH, NOTION_SEARCH, timing, type Reading } from './reader'

beforeEach(() => { timing.retryMs = 0 })

const RELEASES = {
  releases: [
    { id: 'r162', name: '1.6.2', version: '1.6.2', url: 'https://linear.app/x/release/162', slugId: 'aaa162', issueCount: 17, stage: 'Planned', stageType: 'planned' },
    { id: 'r152', name: '1.5.2', version: '1.5.2', slugId: 'aaa152', stage: { name: 'In Progress', type: 'started' } },
  ],
  tracker: '1.6.3 (**target** - 1/5/27) --- 1.6.2 (**target** - 12/22/26) --- ✅ 1.6.1 (**target** - 12/9/26)',
}
const MOB1 = { identifier: 'MOB-1', title: 'Serialize records', status: 'In Progress', statusType: 'started', priority: 'Medium', url: 'https://linear.app/x/MOB-1', gitBranchName: 'feature/mob-1' }
// named by the tracker, but only in the raw results of the release and label calls
const STRAY = { identifier: 'MER-12', title: 'Not from mine', status: 'Todo', statusType: 'unstarted' }
const ISSUES = { '1.6.2': { release: [MOB1], label: [MOB1] }, '1.6.3': { release: null, label: [] } }

const PAGE = [
  '<b>1.6.3 (target  - 1/5/27)</b>',
  '<b><span color="gray">1.6.2 (target  - 12/22/26)</span></b>',
  '<link-preview source="https://linear.app/x/issue/MOB-1" /><br />(moved from 1.6.1) <link-preview source="https://linear.app/x/issue/MER-9/fix-empty-names" />',
  '<b>✅ 1.6.1 (target  - 12/9/26)</b>',
  '<link-preview source="https://linear.app/x/issue/MOB-2" />',
].join('\n')
const withPage = (answer: unknown, page = PAGE) => ({ answer, page })

const LIST_ISSUES = 'mcp__claude_ai_Linear__ListIssues'
const MINE_VIEW = { view: { type: 'All' }, filter: { assignee: { $is: 'current' } } }
// a page of issues as ListIssues gives it: a UUID in id, the key in identifier, no hasMore
const issuePage = (issues: object[], offset: number, totalCount: number) => JSON.stringify({
  totalCount, page: { offset, count: issues.length },
  issues: issues.map((i, n) => ({ id: `00000000-0000-4000-8000-${String(offset + n).padStart(12, '0')}`, ...i })),
})
// every call the prompt spells out, as its JSON arguments
const callsIn = (prompt: string) => [...prompt.matchAll(/ with (\{.*\})/g)].map(m => JSON.parse(m[1]) as Record<string, unknown>)

function stub(settings: ModuleSettings = {}, answers: unknown[] = [RELEASES, ISSUES]) {
  const store = new Map<string, unknown>()
  const queue = [...answers]
  const run = vi.fn(async (_i: AgentRunInput) => {
    const next = queue.shift() ?? { problem: 'nothing left' }
    // withPage: the answer plus the tracker page the fetch brought back
    const paged = next as { answer?: unknown; page?: string }
    if (paged.page !== undefined) return { text: JSON.stringify(paged.answer), toolResults: [{ tool: NOTION_FETCH, input: {}, text: JSON.stringify({ title: 'Release tracker', text: paged.page }) }] }
    // withMine: the answer plus my latest issues, one issue per page
    const withMine = next as { answer?: unknown; mine?: unknown[] }
    if (withMine.mine) {
      return { text: JSON.stringify(withMine.answer), toolResults: [
        { tool: LIST_ISSUES, input: { view: { type: 'Release', releaseId: 'aaa162' } }, text: issuePage([STRAY], 0, 1) },
        { tool: LIST_ISSUES, input: { view: { type: 'All' }, filter: { ...MINE_VIEW.filter, labels: { $any: 'RC 1.6.2' } } }, text: issuePage([STRAY], 0, 1) },
        ...withMine.mine.map((issue, n) => ({ tool: LIST_ISSUES, input: { ...MINE_VIEW, skip: n }, text: issuePage([issue as object], n, withMine.mine!.length) })),
      ] }
    }
    return { text: `Here it is:\n${JSON.stringify(next)}` }
  })
  const sessions: SessionInfo[] = []
  const ctx = {
    module: { id: 'next-release', version: '0.1.0' },
    settings: { project: 'app', account: '', tracker: 'https://notion.so/tracker', model: 'haiku', ...settings },
    storage: {
      get: async (k: string) => store.get(k),
      set: async (k: string, v: unknown) => void store.set(k, v),
      delete: async (k: string) => void store.delete(k),
      list: async (p = '') => [...store.keys()].filter(k => k.startsWith(p)),
    },
    agent: { run },
    sessions: { list: async () => sessions },
    projects: { list: async () => [{ name: 'app', path: '/p/app', account: 'acme' }, { name: 'bare', path: '/p/bare' }], dir: async () => null },
    log: { info: () => {}, warn: () => {}, error: () => {} },
  } as unknown as ForgeContext
  return { ctx, store, run, sessions }
}

const call = (id: string, ctx: ForgeContext, input: unknown = {}) => (server.actions!.find(a => a.id === id)!.run as (i: unknown, c: ForgeContext) => Promise<unknown>)(input, ctx)
const settle = () => new Promise(r => setTimeout(r, 0))

describe('next-release server', () => {
  it('reads the next two releases and my issues in them, under the project account', async () => {
    const s = stub()
    await call('refresh', s.ctx)
    const reading = s.store.get('reading') as Reading
    expect(reading.releases.map(r => [r.version, r.target, r.issues?.length ?? null])).toEqual([['1.6.2', '12/22/26', 1], ['1.6.3', '1/5/27', 0]])
    expect(reading.releases[0].issues![0]).toMatchObject({ id: 'MOB-1', priority: 'Medium', branch: 'feature/mob-1', statusType: 'started' })
    // the tracker was searched, not fetched: only the release and the label are known
    expect(reading.releases[0].issues![0].places).toEqual({ release: true, label: true })
    expect(reading.releases[0].label).toBe('1.6.2 Release Candidate')
    expect(s.run.mock.calls[0][0]).toMatchObject({ account: 'acme', model: 'haiku' })
    expect(s.run.mock.calls[0][0].allowedTools).toEqual(expect.arrayContaining([NOTION_SEARCH, NOTION_FETCH]))
    expect(s.run.mock.calls[0][0].keepToolResults).toEqual([NOTION_FETCH])
    expect(callsIn(s.run.mock.calls[0][0].prompt).map(c => c.stageType)).toEqual(['planned', 'started', 'released'])
    const calls = callsIn(s.run.mock.calls[1][0].prompt)
    // 1.6.3 is only in the tracker: no release to ask, its label still is
    expect(calls.map(c => [c.view, c.filter])).toEqual([
      [{ type: 'Release', releaseId: 'aaa162' }, { assignee: { $is: 'current' } }],
      [{ type: 'All' }, { assignee: { $is: 'current' }, labels: { $any: '1.6.2 Release Candidate' } }],
      [{ type: 'All' }, { assignee: { $is: 'current' }, labels: { $any: '1.6.3 Release Candidate' } }],
    ])
    expect([...callsIn(s.run.mock.calls[0][0].prompt), ...calls].every(c => (c.limit as number) <= 50)).toBe(true)
  })

  it('counts an issue with the release label, and says where each one is: Linear release, label, Notion section', async () => {
    const MER = { identifier: 'MER-9', title: 'Fix empty names', status: 'Code Review', statusType: 'started' }
    const MOB2 = { ...MOB1, identifier: 'MOB-2' }
    // only the tracker names it: found among my issues
    const ONLY = { identifier: 'MER-10', title: 'Only in Notion', status: 'Todo', statusType: 'unstarted' }
    const ELSEWHERE = { ...ONLY, identifier: 'MER-11' }
    const s = stub({ label: 'RC {version}' }, [
      withPage({ ...RELEASES, tracker: null }, PAGE.replace('(moved from 1.6.1)', '<link-preview source="https://linear.app/x/issue/MER-10" /><link-preview source="https://linear.app/x/issue/MER-12" /> (moved from 1.6.1)')),
      { answer: { '1.6.2': { release: [MOB1, MOB2], label: [MOB1, MER] }, '1.6.3': { release: null, label: [] } }, mine: [MOB1, ELSEWHERE, ONLY] },
    ])
    await call('refresh', s.ctx)
    const reading = s.store.get('reading') as Reading
    expect(s.run.mock.calls[1][0].keepToolResults).toEqual([LIST_ISSUES])
    expect(callsIn(s.run.mock.calls[1][0].prompt).filter(c => 'skip' in c).map(c => c.skip)).toEqual([0, 50, 100, 150, 200])
    expect(reading.releases[0].issues!.map(i => [i.id, i.places])).toEqual([
      ['MOB-1', { release: true, label: true, tracker: true }],
      ['MOB-2', { release: true, label: false, tracker: false }],
      ['MER-9', { release: false, label: true, tracker: true }],
      ['MER-10', { release: false, label: false, tracker: true }],
    ])
    // MER-11 is mine but no section names it
    expect(reading.releases.flatMap(r => r.issues ?? []).some(i => i.id === 'MER-11')).toBe(false)
    expect(reading.releases[0].label).toBe('RC 1.6.2')
    // the headers come from the page itself when the search gave nothing
    expect(reading.tracker).toBe(true)
    expect(reading.releases.map(r => [r.version, r.target, r.inTracker])).toEqual([['1.6.2', '12/22/26', true], ['1.6.3', '1/5/27', true]])
  })

  it('without a tracker asks Linear alone', async () => {
    const s = stub({ tracker: '', account: 'other' }, [{ ...RELEASES, tracker: null }, ISSUES])
    await call('refresh', s.ctx)
    expect(s.run.mock.calls[0][0]).toMatchObject({ account: 'other', allowedTools: ['mcp__claude_ai_Linear__ListReleases'] })
  })

  it('keeps the last good reading and the error when the reader fails twice', async () => {
    const s = stub()
    await call('refresh', s.ctx)
    s.run.mockImplementation(async () => ({ text: '{"problem": "Linear is not connected"}' }))
    await expect(call('refresh', s.ctx)).rejects.toThrow('Linear is not connected')
    expect(s.run).toHaveBeenCalledTimes(4)
    const state = await server.routes![0].handler({} as never, s.ctx) as { reading: Reading; lastError: { message: string } }
    expect(state.reading.releases[0].version).toBe('1.6.2')
    expect(state.lastError.message).toContain('Linear is not connected')
  })

  it('needs a project, and one with an account', async () => {
    await expect(call('refresh', stub({ project: '' }).ctx)).rejects.toThrow('no_project')
    await expect(call('refresh', stub({ project: 'bare' }).ctx)).rejects.toThrow('has no account')
  })

  it('reads on open only when stale and a project is set', async () => {
    const s = stub()
    await call('read-if-stale', s.ctx)
    await settle()
    await settle()
    expect(s.run).toHaveBeenCalledTimes(2)
    await call('read-if-stale', s.ctx)
    await settle()
    expect(s.run).toHaveBeenCalledTimes(2)
    const none = stub({ project: '' })
    await call('read-if-stale', none.ctx)
    expect(none.run).not.toHaveBeenCalled()
  })

  it('hides a reading of another project', async () => {
    const s = stub()
    await call('refresh', s.ctx)
    ;(s.ctx.settings as ModuleSettings).project = 'bare'
    const state = await server.routes![0].handler({} as never, s.ctx) as { reading: unknown }
    expect(state.reading).toBeNull()
  })

  it('gives each issue its CW session and the tracker link', async () => {
    const s = stub({ tracker: '32ee7381-7d5e-8064-83ff-e24294627ae7' })
    await call('refresh', s.ctx)
    s.sessions.push({ project: 'app', sessionDir: 'task-MOB-1', type: 'task', status: 'done' }, { project: 'web', sessionDir: 'task-MOB-1', type: 'task', status: 'active' })
    const state = await server.routes![0].handler({} as never, s.ctx) as { sessions: Record<string, unknown>; trackerUrl: string }
    expect(state.sessions).toEqual({ 'MOB-1': { sessionDir: 'task-MOB-1', done: true } })
    expect(state.trackerUrl).toBe('https://www.notion.so/32ee73817d5e806483ffe24294627ae7')
  })
})

describe('mergeIssues', () => {
  const a = { id: 'A-1', title: 'a', status: 'Todo', statusType: 'unstarted' }
  const b = { ...a, id: 'B-1' }
  it('marks nothing when one list was not read or the release is not in Linear', () => {
    expect(mergeIssues({ release: [a], label: null }, true, null, null)).toEqual([{ ...a, places: { release: true } }])
    expect(mergeIssues({ release: null, label: [b] }, true, ['B-1'], null)).toEqual([{ ...b, places: { label: true, tracker: true } }])
    expect(mergeIssues({ release: [a], label: [b] }, false, null, null)).toEqual([{ ...b, places: { label: true } }])
    expect(mergeIssues({ release: null, label: null }, true, [], null)).toBeNull()
    expect(mergeIssues(undefined, true, null, null)).toBeNull()
  })

  it('adds my issues that only the tracker section names', () => {
    const c = { ...a, id: 'C-1' }
    expect(mergeIssues({ release: [a], label: [a] }, true, ['A-1', 'C-1'], [a, b, c])).toEqual([
      { ...a, places: { release: true, label: true, tracker: true } },
      { ...c, places: { release: false, label: false, tracker: true } },
    ])
    expect(mergeIssues({ release: [], label: [] }, true, ['c-1'.toUpperCase()], [c])).toEqual([{ ...c, places: { release: false, label: false, tracker: true } }])
  })
})
