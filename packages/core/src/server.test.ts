import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { createForgeServer } from './server.js'
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createServer, type Server } from 'node:http'
import WebSocket from 'ws'

const TEST_DIR = join(import.meta.dirname, '../.test-server')

describe('Forge Server', () => {
  let server: ReturnType<typeof createForgeServer>

  beforeAll(() => {
    mkdirSync(join(TEST_DIR, 'modules'), { recursive: true })
    server = createForgeServer({
      dataDir: TEST_DIR,
      port: 0,
      version: '9.8.7'
    })
  })

  afterAll(() => {
    server.close()
    rmSync(TEST_DIR, { recursive: true, force: true })
  })

  it('GET /api/health returns ok', async () => {
    const res = await server.fetch('/api/health')
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.status).toBe('ok')
    expect(body.version).toBe('9.8.7')
  })

  it('GET /api/cw/session-states lists no states before any terminal starts', async () => {
    const res = await server.fetch('/api/cw/session-states')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ classifier: 'local', shadow: false, states: {} })
  })

  it('GET /api/cw/screen/:project/:sessionDir reads a tracked terminal\'s screen, its last 120 rows', async () => {
    server.states.track('app::task-SCR-1', 'claude')
    server.states.output('app::task-SCR-1', Array.from({ length: 150 }, (_, i) => `row ${i}`).join('\r\n') + '\r\n')
    const res = await server.fetch('/api/cw/screen/app/task-SCR-1')
    expect(res.status).toBe(200)
    const { screen } = await res.json() as { screen: string }
    const rows = screen.split('\n')
    expect(rows).toHaveLength(120)
    expect(rows[0]).toBe('row 30')
    expect(rows[119]).toBe('row 149')
    server.states.forget('app::task-SCR-1')

    const unknown = await server.fetch('/api/cw/screen/app/task-NOPE')
    expect(unknown.status).toBe(404)
    expect(await unknown.json()).toEqual({ error: 'The session has no live terminal' })
  })

  it('POST /api/cw/terminal/command checks the line and the session before typing', async () => {
    const send = (body: unknown) => server.fetch('/api/cw/terminal/command', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    expect((await send({ project: 'forge', sessionDir: 'task-a', line: 'rm -rf ~' })).status).toBe(400)
    expect((await send({ project: 'forge', line: '/kioku-hachi' })).status).toBe(400)
    expect((await send({ project: 'nope', sessionDir: 'task-a', line: '/kioku-hachi' })).status).toBe(400)
  })

  it('GET /api/projects returns empty array', async () => {
    const res = await server.fetch('/api/projects')
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toEqual([])
  })

  it('POST /api/projects creates a project', async () => {
    const res = await server.fetch('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'test-app', path: '/tmp/test-app' })
    })
    expect(res.status).toBe(201)
    const body = await res.json()
    expect(body.name).toBe('test-app')
  })

  it('GET /api/modules returns empty array', async () => {
    const res = await server.fetch('/api/modules')
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toEqual([])
  })

  it('POST /api/actions/:module/:action returns 404 for missing module', async () => {
    const res = await server.fetch('/api/actions/nonexistent/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId: 'test' })
    })
    expect(res.status).toBe(404)
  })

  it('GET /api/action-logs returns action logs', async () => {
    await server.fetch('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'log-proj', path: '/tmp/log-proj' })
    })

    const res = await server.fetch('/api/action-logs')
    expect(res.status).toBe(200)
    const logs = await res.json()
    expect(Array.isArray(logs)).toBe(true)
  })

  it('GET /api/modules/:module/settings returns settings', async () => {
    const res = await server.fetch('/api/modules/mod-test/settings')
    expect(res.status).toBe(200)
    const settings = await res.json()
    expect(typeof settings).toBe('object')
  })

  it('PUT /api/modules/:module/settings stores settings', async () => {
    const putRes = await server.fetch('/api/modules/mod-test/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ theme: 'dark', port: '8080' })
    })
    expect(putRes.status).toBe(200)

    const getRes = await server.fetch('/api/modules/mod-test/settings')
    const settings = await getRes.json()
    expect(settings).toEqual({ theme: 'dark', port: '8080' })
  })

  it('GET /api/registry/search returns results', async () => {
    const res = await server.fetch('/api/registry/search?q=forge')
    expect(res.status).toBe(200)
    const body = await res.json() as { results: unknown[] }
    expect(Array.isArray(body.results)).toBe(true)
  })
})

describe('Forge Server with auth', () => {
  let authServer: ReturnType<typeof createForgeServer>
  const AUTH_DIR = join(import.meta.dirname, '../.test-server-auth')

  beforeAll(() => {
    mkdirSync(join(AUTH_DIR, 'modules'), { recursive: true })
    authServer = createForgeServer({
      dataDir: AUTH_DIR,
      authToken: 'my-secret'
    })
  })

  afterAll(() => {
    authServer.close()
    rmSync(AUTH_DIR, { recursive: true, force: true })
  })

  it('health endpoint works without token', async () => {
    const res = await authServer.fetch('/api/health')
    expect(res.status).toBe(200)
  })

  it('protected endpoint requires token', async () => {
    const res = await authServer.fetch('/api/projects')
    expect(res.status).toBe(401)
  })

  it('protected endpoint works with valid token', async () => {
    const res = await authServer.fetch('/api/projects', {
      headers: { Authorization: 'Bearer my-secret' }
    })
    expect(res.status).toBe(200)
  })
})

describe('Forge Server modules', () => {
  const dir = join(import.meta.dirname, '../.test-server-modules')
  const fixture = join(import.meta.dirname, '../test/fixtures/modules/valid')

  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it('serves an installed v1 module once the scan is done', async () => {
    mkdirSync(join(dir, 'local/modules'), { recursive: true })
    cpSync(fixture, join(dir, 'local/modules/valid'), { recursive: true })
    const server = createForgeServer({ dataDir: join(dir, 'local'), port: 0 })
    const res = await server.fetch('/api/modules/valid/hello?name=forge')
    expect(await res.json()).toEqual({ hello: 'forge' })
    server.close()
  })

  it('runs a module job at load and lists what it notified', async () => {
    mkdirSync(join(dir, 'jobs/modules'), { recursive: true })
    cpSync(join(fixture, '../watcher'), join(dir, 'jobs/modules/watcher'), { recursive: true })
    const server = createForgeServer({ dataDir: join(dir, 'jobs'), port: 0 })
    await server.modulesReady
    await vi.waitFor(async () => {
      const { items } = await (await server.fetch('/api/modules/notifications')).json() as { items: Array<{ key: string; kind: string; count?: number }> }
      expect(items).toEqual([expect.objectContaining({ key: 'reply', kind: 'attention' }), expect.objectContaining({ key: 'outbox', kind: 'badge', count: 3 })])
    })
    server.close()
  })

  it('disables v1 modules when the server is not local only', async () => {
    mkdirSync(join(dir, 'team/modules'), { recursive: true })
    cpSync(fixture, join(dir, 'team/modules/valid'), { recursive: true })
    const server = createForgeServer({ dataDir: join(dir, 'team'), port: 0, localOnly: false, authToken: 'team-token-0123456789abcdef' })
    const list = await (await server.fetch('/api/modules', { headers: { Authorization: `Bearer ${'team-token-0123456789abcdef'}` } })).json() as Array<{ id: string; state: string; reason?: string }>
    expect(list).toEqual([expect.objectContaining({ id: 'valid', state: 'disabled', reason: 'modules run only in local mode' })])
    server.close()
  })

  it('previews a module folder in local mode and refuses installs in team mode', async () => {
    const preview = (server: ReturnType<typeof createForgeServer>) => server.fetch('/api/modules/install/preview', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer team-token-0123456789abcdef' }, body: JSON.stringify({ spec: fixture }),
    })
    mkdirSync(join(dir, 'preview-local'), { recursive: true })
    mkdirSync(join(dir, 'preview-team'), { recursive: true })
    const local = createForgeServer({ dataDir: join(dir, 'preview-local'), port: 0 })
    const res = await preview(local)
    expect(await res.json()).toMatchObject({ name: '@test/mod-valid', spec: fixture })
    local.close()
    const team = createForgeServer({ dataDir: join(dir, 'preview-team'), port: 0, localOnly: false, authToken: 'team-token-0123456789abcdef' })
    expect((await preview(team)).status).toBe(403)
    team.close()
  })
})

describe('Forge reachable from other machines', () => {
  const DIR = join(import.meta.dirname, '../.test-server-remote')
  const TOKEN = 'remote-token-0123456789abcdef'

  afterAll(() => rmSync(DIR, { recursive: true, force: true }))

  it('refuses to start without a token', () => {
    mkdirSync(join(DIR, 'none'), { recursive: true })
    expect(() => createForgeServer({ dataDir: join(DIR, 'none'), port: 0, localOnly: false })).toThrow(/FORGE_AUTH_TOKEN/)
    expect(() => createForgeServer({ dataDir: join(DIR, 'none'), port: 0, localOnly: false, authToken: 'short' })).toThrow(/at least/)
  })

  it('opens a terminal WebSocket only with the token', async () => {
    mkdirSync(join(DIR, 'ws'), { recursive: true })
    const forge = createForgeServer({ dataDir: join(DIR, 'ws'), port: 0, localOnly: false, authToken: TOKEN })
    const http: Server = createServer((_req, res) => res.end())
    forge.attachTerminalWs(http)
    await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve))
    const { port } = http.address() as { port: number }
    const url = `ws://127.0.0.1:${port}/ws/terminal/demo/demo-session`

    // resolves with the HTTP status of the upgrade: 101 when it opened, else what the server answered
    const upgrade = (headers: Record<string, string>) => new Promise<number>((resolve) => {
      const ws = new WebSocket(url, { headers })
      ws.on('upgrade', (res) => { resolve(res.statusCode ?? 0); ws.terminate() })
      ws.on('unexpected-response', (_req, res) => { resolve(res.statusCode ?? 0); ws.terminate() })
      ws.on('error', () => resolve(-1))
    })

    try {
      expect(await upgrade({})).toBe(401)
      expect(await upgrade({ Cookie: 'forge_token=wrong' })).toBe(401)
      expect(await upgrade({ Cookie: `forge_token=${TOKEN}` })).toBe(101)
      expect(await upgrade({ Authorization: `Bearer ${TOKEN}` })).toBe(101)
    } finally {
      await new Promise((resolve) => http.close(resolve))
      forge.close()
    }
  })
})

describe('POST /api/cw/hook-events', () => {
  const HOOK_DIR = join(import.meta.dirname, '../.test-server-hooks')
  const event = (name: string, extra: Record<string, unknown> = {}) => JSON.stringify({ session_id: 's1', hook_event_name: name, ...extra })
  const post = (server: ReturnType<typeof createForgeServer>, headers: Record<string, string>, body: string) =>
    server.fetch('/api/cw/hook-events', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body })

  afterAll(() => rmSync(HOOK_DIR, { recursive: true, force: true }))

  it('accepts an event only with the token Forge gave that session', async () => {
    mkdirSync(join(HOOK_DIR, 'local'), { recursive: true })
    const server = createForgeServer({ dataDir: join(HOOK_DIR, 'local'), port: 0 })
    expect(server.listening(4555)).toBe(join(HOOK_DIR, 'local', 'hooks', 'claude-4555.json'))
    const a = server.hooks.launch('app::a')!
    const b = server.hooks.launch('app::b')!
    const as = (key: string, token: string) => ({ 'X-Forge-Hook-Session': encodeURIComponent(key), 'X-Forge-Hook-Token': token })
    expect((await post(server, as('app::a', a.token), event('Stop'))).status).toBe(204)
    expect((await post(server, as('app::a', b.token), event('Stop'))).status).toBe(401)
    expect((await post(server, as('app::a', 'nope'), event('Stop'))).status).toBe(401)
    expect((await post(server, as('app::zzz', a.token), event('Stop'))).status).toBe(401)
    expect((await post(server, { 'X-Forge-Hook-Session': 'app::a' }, event('Stop'))).status).toBe(401)
    expect((await post(server, as('app::a', a.token), 'not json')).status).toBe(400)
    expect((await post(server, as('app::a', a.token), '{"session_id":"s1"}')).status).toBe(400)
    // a PostToolUse after a large Read is accepted and read from its head
    const big = event('PostToolUse', { tool_name: 'Read', tool_response: 'x'.repeat(400 * 1024) })
    expect((await post(server, as('app::a', a.token), big)).status).toBe(204)
    const n = server.hooks.launch('diseño::x')!
    expect((await post(server, as('diseño::x', n.token), event('Stop'))).status).toBe(204)
    expect((await post(server, { 'X-Forge-Hook-Session': '%E0%A4%A', 'X-Forge-Hook-Token': n.token }, event('Stop'))).status).toBe(401)
    server.hooks.revoke('app::a')
    expect((await post(server, as('app::a', a.token), event('Stop'))).status).toBe(401)
    server.close()
  })

  it('follows the subagents of the session it tracks and serves a finished one\'s transcript', async () => {
    mkdirSync(join(HOOK_DIR, 'subagents'), { recursive: true })
    const server = createForgeServer({ dataDir: join(HOOK_DIR, 'subagents'), port: 0 })
    server.listening(4557)
    const a = server.hooks.launch('app::a')!
    const as = { 'X-Forge-Hook-Session': 'app%3A%3Aa', 'X-Forge-Hook-Token': a.token }
    // not tracked yet: nothing is kept
    await post(server, as, event('SubagentStart', { agent_id: 'early', agent_type: 'Explore' }))
    server.states.track('app::a', 'claude')
    const transcript = join(HOOK_DIR, 'subagents', 'agent-a1.jsonl')
    writeFileSync(transcript, JSON.stringify({ type: 'user', message: { content: 'Find it' } }) + '\n')
    await post(server, as, event('SessionStart', { source: 'startup' }))
    await post(server, as, event('PreToolUse', { tool_name: 'Agent', tool_input: { description: 'Find it', subagent_type: 'Explore' } }))
    await post(server, as, event('SubagentStart', { agent_id: 'a1', agent_type: 'Explore' }))
    await post(server, as, event('PreToolUse', { agent_id: 'a1', agent_type: 'Explore', tool_name: 'Grep', tool_input: { pattern: 'x' } }))
    // a teammate's subagent is not this session's
    await post(server, as, event('SubagentStart', { session_id: 'mate', agent_id: 'm1', agent_type: 'Plan' }))
    let view = await (await server.fetch('/api/cw/subagents/app/a')).json() as { agents: Array<{ id: string; description: string; state: string; tool: { name: string } }> }
    expect(view.agents.map(x => [x.id, x.description, x.state, x.tool?.name])).toEqual([['a1', 'Find it', 'working', 'Grep']])
    expect((await server.fetch('/api/cw/subagents/app/a/a1')).status).toBe(404)
    await post(server, as, event('SubagentStop', { agent_id: 'a1', agent_transcript_path: transcript }))
    view = await (await server.fetch('/api/cw/subagents/app/a')).json() as typeof view
    expect(view.agents[0].state).toBe('done')
    expect(await (await server.fetch('/api/cw/subagents/app/a/a1')).json()).toEqual({ prompt: 'Find it', steps: [], answer: null })
    expect((await server.fetch('/api/cw/subagents/app/a/nope')).status).toBe(404)
    server.close()
  })

  it('needs no FORGE_AUTH_TOKEN, while every other route still does', async () => {
    mkdirSync(join(HOOK_DIR, 'remote'), { recursive: true })
    const token = 'remote-token-0123456789abcdef'
    const server = createForgeServer({ dataDir: join(HOOK_DIR, 'remote'), port: 0, localOnly: false, authToken: token })
    server.listening(4556, '0.0.0.0')
    const a = server.hooks.launch('app::a')!
    expect((await post(server, { 'X-Forge-Hook-Session': 'app%3A%3Aa', 'X-Forge-Hook-Token': a.token }, event('Stop'))).status).toBe(204)
    expect((await post(server, {}, event('Stop'))).status).toBe(401)
    expect((await server.fetch('/api/cw/session-states')).status).toBe(401)
    expect((await server.fetch('/api/cw/session-states', { headers: { Authorization: `Bearer ${token}` } })).status).toBe(200)
    server.close()
  })
})

describe('parseHookEvent', () => {
  it('keeps the subagent fields and a short tool target, never tool input or output', async () => {
    const { parseHookEvent } = await import('./server.js')
    const agentCall = parseHookEvent(JSON.stringify({
      hook_event_name: 'PreToolUse', session_id: 's', transcript_path: '/t/s.jsonl', tool_name: 'Agent', tool_use_id: 'u',
      tool_input: { description: 'Read a.txt', prompt: 'the whole long prompt', subagent_type: 'Explore' },
    }))
    expect(agentCall).toEqual({
      name: 'PreToolUse', sessionId: 's', source: undefined, notificationType: undefined,
      toolName: 'Agent', toolTarget: 'Read a.txt', transcriptPath: '/t/s.jsonl', task: { description: 'Read a.txt', subagentType: 'Explore' },
    })
    const inside = parseHookEvent(JSON.stringify({ hook_event_name: 'PreToolUse', session_id: 's', agent_id: 'a1', agent_type: 'Explore', tool_name: 'Write', tool_input: { file_path: '/r/notes.md', content: 'secret' } }))
    expect(inside).toMatchObject({ agentId: 'a1', agentType: 'Explore', toolName: 'Write', toolTarget: 'notes.md' })
    expect(JSON.stringify(inside)).not.toContain('secret')
    const stop = parseHookEvent(JSON.stringify({
      hook_event_name: 'SubagentStop', session_id: 's', agent_id: 'a1', agent_transcript_path: '/t/s/subagents/agent-a1.jsonl', last_assistant_message: 'secret',
      background_tasks: [{ id: 'zz', description: 'other' }, { id: 'a1', description: 'Read a.txt', type: 'subagent' }],
    }))
    expect(stop).toMatchObject({ agentId: 'a1', agentTranscriptPath: '/t/s/subagents/agent-a1.jsonl', description: 'Read a.txt' })
    expect(JSON.stringify(stop)).not.toContain('secret')
    // a large event is read from its head
    const big = parseHookEvent(JSON.stringify({ session_id: 's', agent_id: 'a1', hook_event_name: 'PostToolUse', tool_name: 'Read', tool_response: 'x'.repeat(400 * 1024) }))
    expect(big).toMatchObject({ name: 'PostToolUse', agentId: 'a1', toolName: 'Read' })
  })

  it('keeps a prompt\'s first words on one line', async () => {
    const { parseHookEvent } = await import('./server.js')
    expect(parseHookEvent(JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 's', prompt: '  Sort out\n\nthe shorts   script  ' }))?.prompt).toBe('Sort out the shorts script')
    expect(parseHookEvent(JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 's', prompt: 'x'.repeat(500) }))?.prompt).toHaveLength(90)
  })

  it('keeps four short fields of a plain event and nothing else', async () => {
    const { parseHookEvent } = await import('./server.js')
    expect(parseHookEvent(JSON.stringify({ hook_event_name: 'Notification', session_id: 's', notification_type: 'permission_prompt', message: 'secret' })))
      .toEqual({ name: 'Notification', sessionId: 's', source: undefined, notificationType: 'permission_prompt' })
    expect(parseHookEvent('[]')).toBeNull()
    expect(parseHookEvent(JSON.stringify({ hook_event_name: 'x'.repeat(300) }))).toBeNull()
  })
})

describe('General sessions in /api/cw/spaces', () => {
  const dir = join(import.meta.dirname, '../.test-server-general')
  const session = {
    project: '__general', type: 'general', account: 'default', workflow: '', worktree: '/tmp', notes: '',
    status: 'active', created: new Date().toISOString(), last_opened: new Date().toISOString(), opens: 0, sessionDir: 'general-default-9',
  }
  let server: ReturnType<typeof createForgeServer>

  beforeAll(() => {
    mkdirSync(join(dir, 'cw/sessions'), { recursive: true })
    mkdirSync(join(dir, 'modules'), { recursive: true })
    writeFileSync(join(dir, 'general-sessions.json'), JSON.stringify({ '__general::general-default-9': session }))
    server = createForgeServer({ dataDir: dir, cwDir: join(dir, 'cw'), port: 0, version: '1.0.0' })
  })

  afterAll(() => {
    server.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it('a general session whose tab closes stays in /spaces until it is marked done', async () => {
    const dirs = async () => ((await (await server.fetch('/api/cw/spaces')).json()) as { sessionDir: string }[]).map((s) => s.sessionDir)
    const post = (path: string, body: unknown) => server.fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    expect(await dirs()).toContain('general-default-9')
    expect((await post('/api/cw/terminal/kill', { project: '__general', sessionDir: 'general-default-9' })).status).toBe(200)
    expect(await dirs()).toContain('general-default-9')
    expect((await post('/api/cw/done', { project: '__general', sessionDir: 'general-default-9', type: 'general' })).status).toBe(200)
    expect(await dirs()).not.toContain('general-default-9')
  })
})

describe('Phone session routes', () => {
  const DIR = join(import.meta.dirname, '../.test-server-phone-session')
  afterAll(() => rmSync(DIR, { recursive: true, force: true }))

  it('serves a session\'s conversation from the transcript its hooks named', async () => {
    mkdirSync(DIR, { recursive: true })
    const server = createForgeServer({ dataDir: DIR, port: 0, cwDir: join(DIR, 'cw') })
    server.listening(4561)
    expect((await server.fetch('/api/cw/conversation/app/a')).status).toBe(404)
    const a = server.hooks.launch('app::a')!
    server.states.track('app::a', 'claude')
    const transcript = join(import.meta.dirname, '__fixtures__', 'transcripts', 'session.jsonl')
    await server.fetch('/api/cw/hook-events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forge-Hook-Session': 'app%3A%3Aa', 'X-Forge-Hook-Token': a.token },
      body: JSON.stringify({ session_id: 's1', hook_event_name: 'SessionStart', source: 'startup', transcript_path: transcript }),
    })
    const res = await server.fetch('/api/cw/conversation/app/a')
    expect(res.status).toBe(200)
    expect(((await res.json()) as { cursor: string }).cursor).toBe('u-010:0')
    server.close()
  })

  it('refuses a reply, a permission answer or Remote Control for a session with no live terminal', async () => {
    mkdirSync(DIR, { recursive: true })
    const server = createForgeServer({ dataDir: DIR, port: 0, cwDir: join(DIR, 'cw') })
    const post = (path: string, body: unknown) => server.fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    expect((await post('/api/cw/reply/app/a', { text: 'hi' })).status).toBe(409)
    expect((await post('/api/cw/permission/app/a', { answer: 'allow' })).status).toBe(409)
    expect((await post('/api/cw/permission/app/a', { answer: 'always' })).status).toBe(400)
    expect((await post('/api/cw/remote-control/app/a', {})).status).toBe(409)
    server.close()
  })
})
