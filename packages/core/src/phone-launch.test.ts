import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { launchSession, pendingSessions } from './cw-start.js'
import { createForgeServer } from './server.js'
import { GeneralSessions } from './general-sessions.js'
import type { CWReader } from './cw-reader.js'
import type { PTYManager } from './pty-manager.js'
import type { CWSession } from './cw-types.js'

// a PTY manager that only remembers what it spawned
function fakeManager() {
  const live = new Set<string>()
  const getOrCreate = vi.fn((project: string, sessionDir: string) => { live.add(`${project}::${sessionDir}`); return { id: 'pty' } })
  return { manager: { getOrCreate, has: (key: string) => live.has(key) } as unknown as PTYManager, getOrCreate }
}

describe('launchSession', () => {
  const session = { project: 'app', type: 'task', task: 'ABC-1', sessionDir: 'task-ABC-1', account: 'acme' } as CWSession
  const reader = { getSession: (project: string, dir: string) => project === 'app' && dir === 'task-ABC-1' ? session : null } as unknown as CWReader

  afterEach(() => pendingSessions.clear())

  it('starts a known session headless and is idempotent', () => {
    const { manager, getOrCreate } = fakeManager()
    const deps = { reader, manager, general: new GeneralSessions() }
    expect(launchSession('app', 'task-ABC-1', deps)).toBe('started')
    expect(getOrCreate).toHaveBeenCalledWith('app', 'task-ABC-1', session, { isNew: false, headless: true })
    expect(launchSession('app', 'task-ABC-1', deps)).toBe('live')
    expect(getOrCreate).toHaveBeenCalledTimes(1)
  })

  it('knows no session that CW, a pending start or the general list do not', () => {
    const { manager, getOrCreate } = fakeManager()
    expect(launchSession('app', 'task-NOPE', { reader, manager, general: new GeneralSessions() })).toBe('unknown')
    expect(getOrCreate).not.toHaveBeenCalled()
  })

  it('starts a session /start just prepared as new', () => {
    const { manager, getOrCreate } = fakeManager()
    const fresh = { ...session, task: 'ABC-2', sessionDir: 'task-ABC-2' }
    pendingSessions.set('app::task-ABC-2', fresh)
    expect(launchSession('app', 'task-ABC-2', { reader, manager, general: new GeneralSessions() })).toBe('started')
    expect(getOrCreate).toHaveBeenCalledWith('app', 'task-ABC-2', fresh, { isNew: true, headless: true })
  })

  it('says so when the terminal cannot spawn', () => {
    const manager = { getOrCreate: () => null, has: () => false } as unknown as PTYManager
    expect(launchSession('app', 'task-ABC-1', { reader, manager, general: new GeneralSessions() })).toBe('failed')
  })
})

describe('POST /api/cw/launch/:project/:sessionDir', () => {
  const dir = join(import.meta.dirname, '../.test-phone-launch')
  let server: ReturnType<typeof createForgeServer>

  beforeAll(() => {
    mkdirSync(join(dir, 'cw/sessions'), { recursive: true })
    mkdirSync(join(dir, 'modules'), { recursive: true })
    server = createForgeServer({ dataDir: dir, cwDir: join(dir, 'cw'), port: 0, version: '1.0.0' })
  })

  afterAll(() => {
    server.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it('answers 404 for a session nobody knows', async () => {
    const res = await server.fetch('/api/cw/launch/app/task-NOPE', { method: 'POST' })
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'Unknown session' })
  })
})
