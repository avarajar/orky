import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { AgentRunInput, ForgeContext, ModuleSettings, SessionInfo } from '@forge-dev/sdk'
import server from './server'
import { NOTION_SEARCH, timing, type Reading } from './reader'

beforeEach(() => { timing.retryMs = 0 })

const RELEASES = {
  releases: [
    { id: 'r162', name: '1.6.2', version: '1.6.2', url: 'https://linear.app/x/release/162', slugId: 'aaa162', issueCount: 17, stage: 'Planned', stageType: 'planned' },
    { id: 'r152', name: '1.5.2', version: '1.5.2', slugId: 'aaa152', stage: { name: 'In Progress', type: 'started' } },
  ],
  tracker: '1.6.3 (**target** - 1/5/27) --- 1.6.2 (**target** - 12/22/26) --- ✅ 1.6.1 (**target** - 12/9/26)',
}
const ISSUES = { aaa162: [{ id: 'MOB-1', title: 'Serialize records', status: 'In Progress', statusType: 'started', priority: { name: 'Medium' }, url: 'https://linear.app/x/MOB-1', gitBranchName: 'feature/mob-1' }] }

function stub(settings: ModuleSettings = {}, answers: unknown[] = [RELEASES, ISSUES]) {
  const store = new Map<string, unknown>()
  const queue = [...answers]
  const run = vi.fn(async (_i: AgentRunInput) => ({ text: `Here it is:\n${JSON.stringify(queue.shift() ?? { problem: 'nothing left' })}` }))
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
    expect(reading.releases.map(r => [r.version, r.target, r.issues?.length ?? null])).toEqual([['1.6.2', '12/22/26', 1], ['1.6.3', '1/5/27', null]])
    expect(reading.releases[0].issues![0]).toMatchObject({ id: 'MOB-1', priority: 'Medium', branch: 'feature/mob-1', statusType: 'started' })
    expect(s.run.mock.calls[0][0]).toMatchObject({ account: 'acme', model: 'haiku' })
    expect(s.run.mock.calls[0][0].allowedTools).toContain(NOTION_SEARCH)
    expect(s.run.mock.calls[1][0].prompt).toContain('aaa162')
  })

  it('without a tracker asks Linear alone', async () => {
    const s = stub({ tracker: '', account: 'other' }, [{ ...RELEASES, tracker: null }, ISSUES])
    await call('refresh', s.ctx)
    expect(s.run.mock.calls[0][0]).toMatchObject({ account: 'other', allowedTools: ['mcp__claude_ai_Linear__list_releases'] })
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
