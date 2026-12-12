import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@forge-dev/ui', () => ({ showToast: vi.fn() }))
vi.mock('./mcps.js', () => ({ disabledMcpsFor: vi.fn(async () => ['mcp__slack']) }))
vi.mock('../hooks/useInfra.js', () => ({ announceSessionEnv: vi.fn() }))

const { quickStart } = await import('./quickStart.js')
const { harnesses } = await import('../hooks/useHarnesses.js')
const { agentConfig } = await import('../hooks/useModels.js')

const projects = { app: { path: '/p/app', account: 'acme' } }
const fetchMock = vi.fn()

beforeEach(() => {
  harnesses.value = null
  agentConfig.value = { profiles: [], defaults: {} }
  fetchMock.mockReset()
  fetchMock.mockImplementation(async (url: string) => url === '/api/cw/agents'
    ? { ok: true, json: async () => agentConfig.value }
    : { json: async () => ({ ok: true, session: { project: 'app', sessionDir: 'task-MOB-1' } }) })
  vi.stubGlobal('fetch', fetchMock)
})

describe('quickStart', () => {
  it('posts what the start card posts and hands back the session', async () => {
    const outcome = await quickStart({ type: 'dev', project: 'app', account: 'acme', value: 'MOB-1', projects })
    expect(outcome).toEqual({ kind: 'started', session: { project: 'app', sessionDir: 'task-MOB-1' } })
    const [url, init] = fetchMock.mock.calls.find(([u]) => u === '/api/cw/start') as [string, { body: string }]
    expect(url).toBe('/api/cw/start')
    expect(JSON.parse(init.body)).toEqual({ type: 'dev', project: 'app', task: 'MOB-1', account: 'acme', disabledMcps: ['mcp__slack'] })
  })

  it('keeps a spoken description beside the task', async () => {
    await quickStart({ type: 'dev', project: 'app', account: 'acme', value: 'export-csv', projects, description: 'export the session list as CSV' })
    const [, init] = fetchMock.mock.calls.find(([u]) => u === '/api/cw/start') as [string, { body: string }]
    expect(JSON.parse(init.body)).toMatchObject({ task: 'export-csv', description: 'export the session list as CSV' })
  })

  it('sends a loop to New task instead of starting it', async () => {
    expect(await quickStart({ type: 'loop', project: 'app', account: 'acme', value: 'every hour', projects })).toEqual({ kind: 'drawer' })
    expect(fetchMock).not.toHaveBeenCalledWith('/api/cw/start', expect.anything())
  })

  it('sends the type default model, and the pick over it', async () => {
    agentConfig.value = { profiles: [{ id: 'opus', name: 'Opus', harness: 'claude', model: 'opus' }], defaults: { task: 'opus' } }
    await quickStart({ type: 'dev', project: 'app', account: 'acme', value: 'MOB-1', projects })
    await quickStart({ type: 'dev', project: 'app', account: 'acme', value: 'MOB-2', projects, model: 'claude-sonnet-5-5' })
    await quickStart({ type: 'dev', project: 'app', account: 'acme', value: 'MOB-3', projects, model: '' })
    const models = fetchMock.mock.calls.filter(([u]) => u === '/api/cw/start').map(([, init]) => JSON.parse((init as { body: string }).body).model)
    expect(models).toEqual(['opus', 'claude-sonnet-5-5', undefined])
  })

  it('reports a refused start', async () => {
    fetchMock.mockResolvedValue({ json: async () => ({ ok: false, error: 'already exists', defaults: {} }) })
    expect(await quickStart({ type: 'dev', project: 'app', account: 'acme', value: 'MOB-1', projects })).toEqual({ kind: 'failed' })
  })
})
