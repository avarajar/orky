import { describe, it, expect, beforeEach, afterAll } from 'vitest'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Hono } from 'hono'
import { CWReader } from './cw-reader.js'
import { GeneralSessions } from './general-sessions.js'
import { cwRoutes } from './cw-routes.js'
import { pendingSessions, takeSession } from './cw-start.js'
import { buildLaunch } from './pty-manager.js'
import type { CWSession } from './cw-types.js'

const TEST_CW = join(import.meta.dirname, '../.test-session-mcps')
const TASK_DIR = join(TEST_CW, 'sessions/app/task-fix')
const ID = '0b7c3f8e-1d2a-4c5b-9e6f-7a8b9c0d1e2f'

const general = (overrides: Partial<CWSession> = {}): CWSession => ({
  project: '__general', type: 'general', account: 'work', workflow: '', worktree: '/tmp', notes: '',
  status: 'active', created: new Date().toISOString(), last_opened: '', opens: 0, sessionDir: 'general-work-1', ...overrides,
})

const writeTask = (extra: Record<string, unknown> = {}) => {
  mkdirSync(TASK_DIR, { recursive: true })
  writeFileSync(join(TASK_DIR, 'session.json'), JSON.stringify({
    project: 'app', task: 'fix', type: 'task', account: 'work', worktree: '/tmp/app', notes: '',
    status: 'active', created: '2026-12-01T00:00:00Z', last_opened: '2026-12-01T00:00:00Z', opens: 1, ...extra,
  }))
}

describe('session MCPs route', () => {
  let store: GeneralSessions
  let live: Map<string, string[]>
  let app: Hono

  const put = (path: string, body: unknown) => app.request(`/api/cw/session/${path}/mcps`, {
    method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  })

  beforeEach(() => {
    rmSync(TEST_CW, { recursive: true, force: true })
    writeTask()
    writeFileSync(join(TASK_DIR, 'forge.json'), JSON.stringify({ disabledMcps: ['mcp__linear', 'mcp__claude_ai_Gmail'] }))
    store = new GeneralSessions()
    store.remember('__general::general-work-1', general({ disabledMcps: ['mcp__claude_ai_Gmail'], harness_session_id: ID }))
    live = new Map()
    pendingSessions.clear()
    app = new Hono()
    app.route('/api/cw', cwRoutes(new CWReader(TEST_CW), { general: store, liveMcps: (key) => live.get(key) ?? null }))
  })

  afterAll(() => {
    rmSync(TEST_CW, { recursive: true, force: true })
    pendingSessions.clear()
  })

  it("answers a task session's saved list and no launch without a terminal", async () => {
    const res = await app.request('/api/cw/session/app/task-fix/mcps')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ disabledMcps: ['mcp__linear', 'mcp__claude_ai_Gmail'], launched: null })
  })

  it('answers the list the live terminal was launched with', async () => {
    live.set('app::task-fix', ['mcp__linear'])
    expect(await (await app.request('/api/cw/session/app/task-fix/mcps')).json())
      .toEqual({ disabledMcps: ['mcp__linear', 'mcp__claude_ai_Gmail'], launched: ['mcp__linear'] })
  })

  it("turns a claude.ai connector back on in a task session's forge.json", async () => {
    const res = await put('app/task-fix', { disabledMcps: ['mcp__linear'] })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ disabledMcps: ['mcp__linear'], launched: null })
    expect(JSON.parse(readFileSync(join(TASK_DIR, 'forge.json'), 'utf-8'))).toEqual({ disabledMcps: ['mcp__linear'] })
  })

  it('removes forge.json when every MCP is back on', async () => {
    expect((await put('app/task-fix', { disabledMcps: [] })).status).toBe(200)
    expect(existsSync(join(TASK_DIR, 'forge.json'))).toBe(false)
  })

  it('keeps the change in a general session and its file', async () => {
    const res = await put('__general/general-work-1', { disabledMcps: ['mcp__plugin_kioku_kioku'] })
    expect(res.status).toBe(200)
    expect(store.get('__general::general-work-1')?.disabledMcps).toEqual(['mcp__plugin_kioku_kioku'])
  })

  it('updates a session created but not opened yet', async () => {
    pendingSessions.set('app::task-new', { ...general(), project: 'app', type: 'task', task: 'new', sessionDir: 'task-new', disabledMcps: ['mcp__linear'] })
    expect((await put('app/task-new', { disabledMcps: [] })).status).toBe(200)
    expect(pendingSessions.get('app::task-new')?.disabledMcps).toBeUndefined()
  })

  it('refuses a list that is not MCP prefixes, or longer than 64', async () => {
    expect((await put('app/task-fix', { disabledMcps: ['Bash'] })).status).toBe(400)
    expect((await put('app/task-fix', { disabledMcps: 'mcp__linear' })).status).toBe(400)
    expect((await put('app/task-fix', {})).status).toBe(400)
    const many = Array.from({ length: 65 }, (_, i) => `mcp__s${i}`)
    expect((await put('app/task-fix', { disabledMcps: many })).status).toBe(400)
  })

  it('refuses another harness and answers 404 for an unknown session', async () => {
    writeTask({ harness: 'codex' })
    expect((await put('app/task-fix', { disabledMcps: [] })).status).toBe(400)
    expect((await put('app/task-none', { disabledMcps: [] })).status).toBe(404)
    expect((await app.request('/api/cw/session/app/task-none/mcps')).status).toBe(404)
  })

  it('relaunches a task session with the new list, so the connector reaches Claude', async () => {
    await put('app/task-fix', { disabledMcps: ['mcp__linear'] })
    const taken = takeSession(new CWReader(TEST_CW), 'app', 'task-fix', store)
    expect(taken?.isNew).toBe(false)
    const flags = buildLaunch(taken!.session, taken!.isNew).env.CW_CLAUDE_FLAGS ?? ''
    expect(flags).toContain('--disallowedTools=mcp__linear')
    expect(flags).not.toContain('mcp__claude_ai_Gmail')
  })

  it('relaunches a general session in the same conversation with the new list', async () => {
    const transcript = join(TEST_CW, 'transcript.jsonl')
    writeFileSync(transcript, '')
    store.remember('__general::general-work-1', { ...store.get('__general::general-work-1')!, transcriptPath: transcript })
    await put('__general/general-work-1', { disabledMcps: [] })
    const taken = takeSession(new CWReader(TEST_CW), '__general', 'general-work-1', store)
    expect(buildLaunch(taken!.session, taken!.isNew).command).toBe(`cw launch 'work' --resume '${ID}'`)
  })
})
