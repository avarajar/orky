import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@forge-dev/ui', () => ({ showToast: vi.fn() }))
vi.mock('./mcps.js', () => ({ disabledMcpsFor: vi.fn(async () => ['mcp__slack']) }))
vi.mock('../hooks/useInfra.js', () => ({ announceSessionEnv: vi.fn() }))

const { quickStart } = await import('./quickStart.js')
const { harnesses } = await import('../hooks/useHarnesses.js')

const projects = { app: { path: '/p/app', account: 'acme' } }
const fetchMock = vi.fn()

beforeEach(() => {
  harnesses.value = null
  fetchMock.mockReset()
  fetchMock.mockResolvedValue({ json: async () => ({ ok: true, session: { project: 'app', sessionDir: 'task-MOB-1' } }) })
  vi.stubGlobal('fetch', fetchMock)
})

describe('quickStart', () => {
  it('posts what the start card posts and hands back the session', async () => {
    const outcome = await quickStart({ type: 'dev', project: 'app', account: 'acme', value: 'MOB-1', projects })
    expect(outcome).toEqual({ kind: 'started', session: { project: 'app', sessionDir: 'task-MOB-1' } })
    const [url, init] = fetchMock.mock.calls[0] as [string, { body: string }]
    expect(url).toBe('/api/cw/start')
    expect(JSON.parse(init.body)).toEqual({ type: 'dev', project: 'app', task: 'MOB-1', account: 'acme', disabledMcps: ['mcp__slack'] })
  })

  it('sends a loop to New task instead of starting it', async () => {
    expect(await quickStart({ type: 'loop', project: 'app', account: 'acme', value: 'every hour', projects })).toEqual({ kind: 'drawer' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('reports a refused start', async () => {
    fetchMock.mockResolvedValue({ json: async () => ({ ok: false, error: 'already exists' }) })
    expect(await quickStart({ type: 'dev', project: 'app', account: 'acme', value: 'MOB-1', projects })).toEqual({ kind: 'failed' })
  })
})
