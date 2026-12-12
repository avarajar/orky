import { describe, it, expect } from 'vitest'
import { join } from 'node:path'
import { phoneSessionRoutes, type PhoneSessionDeps } from './phone-session-routes.js'

const FIXTURE = join(import.meta.dirname, '__fixtures__', 'transcripts', 'session.jsonl')

function setup(over: Partial<PhoneSessionDeps> = {}) {
  const writes: Array<[string, string]> = []
  const typed: Array<[string, string, string]> = []
  const deps: PhoneSessionDeps = {
    session: () => ({ harness: 'claude', account: 'work' }),
    state: () => undefined,
    readScreen: async () => null,
    hasTerminal: () => true,
    write: (key, data) => { writes.push([key, data]); return true },
    typeLine: (project, sessionDir, text) => { typed.push([project, sessionDir, text]); return true },
    transcript: () => null,
    ...over,
  }
  const app = phoneSessionRoutes(deps)
  const post = (path: string, body: unknown) => app.request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  return { app, post, writes, typed }
}

describe('GET /conversation/:project/:sessionDir', () => {
  it('reads the transcript the session is known by, newer items after a cursor', async () => {
    const { app } = setup({ transcript: (key) => (key === 'app::task-1' ? FIXTURE : null) })
    const res = await app.request('/conversation/app/task-1')
    expect(res.status).toBe(200)
    const body = await res.json() as { items: Array<{ id: string }>; cursor: string }
    expect(body.items).toHaveLength(6)
    expect(body.cursor).toBe('u-010:0')
    const after = await (await app.request('/conversation/app/task-1?after=u-009:0')).json() as typeof body
    expect(after.items.map(i => i.id)).toEqual(['u-010:0'])
  })

  it('answers 404 when no transcript is known or it cannot be read', async () => {
    const none = setup()
    const res = await none.app.request('/conversation/app/task-1')
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'No conversation known for this session yet' })
    const missing = setup({ transcript: () => join(import.meta.dirname, 'nope.jsonl') })
    expect((await missing.app.request('/conversation/app/task-1')).status).toBe(404)
  })

  it('answers 400 for another harness', async () => {
    const { app } = setup({ session: () => ({ harness: 'codex', account: 'work' }), transcript: () => FIXTURE })
    expect((await app.request('/conversation/app/task-1')).status).toBe(400)
  })
})
