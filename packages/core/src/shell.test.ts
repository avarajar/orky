import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { connect as netConnect, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { WebSocket } from 'ws'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { IPty } from 'node-pty'
import type { CWSession } from './cw-types.js'
import { IDLE_TIMEOUT_MS } from './pty-manager.js'
import { REFUSED_CLOSE_CODE } from './pty-routes.js'
import { createForgeServer } from './server.js'
import { SHELL_SCROLLBACK_CHARS, ShellManager, shellEnv, type ShellServerMessage, type ShellView } from './shell-manager.js'

const session = (extra: Partial<CWSession> = {}): CWSession => ({
  project: 'lantern', type: 'task', account: 'home', worktree: '', notes: '', status: 'active',
  created: '2026-01-01T00:00:00Z', last_opened: '2026-01-01T00:00:00Z', opens: 1, ...extra,
})

describe('shellEnv', () => {
  it("leaves out Orky's, CW's and the harnesses' variables", () => {
    expect(shellEnv({
      PATH: '/bin', HOME: '/home/x', LC_ALL: 'C', CW_HOME: '/cw', FORGE_AUTH_TOKEN: 'a', FORGE_DB_URL: 'b', TYPESAFE_API_KEY: 'c', FORGE_HOOK_TOKEN: 'd',
      FORGE_HOOK_SESSION: 'e', FORGE_PORT: '1', CW_HARNESS: 'codex', CW_CLAUDE_FLAGS: '--x', CLAUDECODE: '1', CLAUDE_CONFIG_DIR: '/c', CLAUDE_CODE_X: '1', CODEX_HOME: '/d', OPENCODE_CONFIG: '/o', PI_CODING_AGENT_DIR: '/p',
    })).toEqual({ PATH: '/bin', HOME: '/home/x', LC_ALL: 'C', CW_HOME: '/cw', COLORTERM: 'truecolor' })
    expect(shellEnv({}).LANG).toBe('en_US.UTF-8')
  })
})

describe('ShellManager', () => {
  let dir: string
  let now: number
  let known: Record<string, CWSession>
  let shells: ShellManager
  let ptys: Array<{ cwd: string; env: Record<string, string>; output: (d: string) => void; exit: (code: number) => void; write: ReturnType<typeof vi.fn>; resize: ReturnType<typeof vi.fn>; kill: ReturnType<typeof vi.fn> }>

  const view = () => {
    const sent: ShellServerMessage[] = []
    const closed: string[] = []
    const v: ShellView = { send: m => sent.push(m), close: r => closed.push(r) }
    return { ...v, v, sent, closed }
  }

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'orky-shell-'))
    now = 0
    ptys = []
    known = { 'lantern::task-a': session({ worktree: dir }) }
    shells = new ShellManager({
      session: (p, s) => known[`${p}::${s}`] ?? null,
      projectPath: () => dir,
      generalDir: join(dir, 'general'),
      baseEnv: () => ({ DOCKER_HOST: 'unix:///x' }),
      sessionEnv: () => ({ DATABASE_URL: 'postgres://own' }),
      now: () => now,
      spawn: (_shell, { cwd, env }) => {
        let output: (d: string) => void = () => {}
        let exit: (e: { exitCode: number }) => void = () => {}
        const p = { cwd, env, output: (d: string) => output(d), exit: (code: number) => exit({ exitCode: code }), write: vi.fn(), resize: vi.fn(), kill: vi.fn() }
        ptys.push(p)
        return {
          onData: (fn: (d: string) => void) => { output = fn; return { dispose: () => { output = () => {} } } },
          onExit: (fn: (e: { exitCode: number }) => void) => { exit = fn; return { dispose: () => { exit = () => {} } } },
          write: p.write, resize: p.resize, kill: p.kill,
        } as unknown as IPty
      },
    })
  })
  afterEach(() => { shells.dispose(); rmSync(dir, { recursive: true, force: true }) })

  it('shares one shell between views and replays bounded scrollback', () => {
    const a = view()
    const b = view()
    shells.attach('lantern', 'task-a', a.v)
    expect(ptys[0]).toMatchObject({ cwd: dir, env: { DOCKER_HOST: 'unix:///x', DATABASE_URL: 'postgres://own' } })
    ptys[0].output('hello ')
    ptys[0].output('there')
    shells.attach('lantern', 'task-a', b.v)
    expect(ptys).toHaveLength(1)
    expect(a.sent).toEqual([{ type: 'output', data: 'hello ' }, { type: 'output', data: 'there' }])
    expect(b.sent).toEqual([{ type: 'scrollback', data: 'hello there' }])
    for (let i = 0; i < 30; i++) ptys[0].output(String(i % 10).repeat(10_000))
    ptys[0].output('z'.repeat(SHELL_SCROLLBACK_CHARS + 5))
    ptys[0].output('end')
    const c = view()
    shells.attach('lantern', 'task-a', c.v)
    const [past] = c.sent
    expect(past.type === 'scrollback' && past.data.endsWith('end') && past.data.length <= SHELL_SCROLLBACK_CHARS).toBe(true)
  })

  it('takes only input and sane sizes', () => {
    const a = view()
    shells.attach('lantern', 'task-a', a.v)
    const send = (m: unknown) => shells.receive('lantern', 'task-a', a.v, typeof m === 'string' ? m : JSON.stringify(m))
    for (const m of ['{', 'null', '7', '[]', { type: 'input', data: 5 }, { type: 'resize' }, { type: 'resize', cols: 0, rows: 20 }, { type: 'resize', cols: -5, rows: 20 }, { type: 'resize', cols: '80', rows: 20 }, '{"type":"resize","cols":1e999,"rows":20}']) send(m)
    expect(ptys[0].write).not.toHaveBeenCalled()
    expect(ptys[0].resize).not.toHaveBeenCalled()
    send({ type: 'input', data: 'ls\r' })
    send({ type: 'resize', cols: 99_999, rows: 99_999 })
    send({ type: 'resize', cols: 80.7, rows: 24 })
    expect(ptys[0].write).toHaveBeenCalledWith('ls\r')
    expect(ptys[0].resize.mock.calls).toEqual([[500, 300], [80, 24]])
    shells.receive('lantern', 'task-a', view().v, JSON.stringify({ type: 'input', data: 'x' }))
    expect(ptys[0].write).toHaveBeenCalledTimes(1)
  })

  it('finds the folder of each kind of session, and says why there is none', () => {
    Object.assign(known, {
      'g::1': session({ type: 'general' }),
      'l::1': session({ type: 'loop' }),
      'new::1': session(),
      'gone::1': session({ worktree: join(dir, 'missing') }),
      'done::1': session({ worktree: dir, status: 'done' }),
    })
    const attach = (p: string) => shells.attach(p, '1', view().v)
    expect(attach('g')).toEqual({ ok: true })
    expect(ptys.at(-1)?.cwd).toBe(join(dir, 'general'))
    expect(attach('l')).toEqual({ ok: true })
    expect(ptys.at(-1)?.cwd).toBe(dir)
    for (const p of ['new', 'gone', 'done', 'unknown']) expect(attach(p)).toEqual({ ok: false, error: expect.any(String) })
    expect(ptys).toHaveLength(2)
  })

  it('reports the exit and opens a fresh one next time', () => {
    const a = view()
    shells.attach('lantern', 'task-a', a.v)
    ptys[0].exit(3)
    expect(a.sent).toEqual([{ type: 'exit', code: 3 }])
    expect(a.closed).toEqual(['refused'])
    expect(shells.has('lantern::task-a')).toBe(false)
    shells.attach('lantern', 'task-a', view().v)
    expect(ptys).toHaveLength(2)
  })

  it('ends after the terminal idle limit with no views, and not before', () => {
    const a = view()
    shells.attach('lantern', 'task-a', a.v)
    now = IDLE_TIMEOUT_MS * 2
    shells.check()
    expect(ptys[0].kill).not.toHaveBeenCalled()
    shells.detach('lantern', 'task-a', a.v)
    now += IDLE_TIMEOUT_MS
    shells.check()
    expect(ptys[0].kill).not.toHaveBeenCalled()
    now += 1
    shells.check()
    expect(ptys[0].kill).toHaveBeenCalledOnce()
  })

  it('ends when its folder goes, its session is done or its project is removed', () => {
    const work = join(dir, 'work')
    mkdirSync(work)
    known['lantern::task-b'] = session({ worktree: work })
    known['other::task-c'] = session({ worktree: dir })
    const [a, b, c] = [view(), view(), view()]
    shells.attach('lantern', 'task-a', a.v)
    shells.attach('lantern', 'task-b', b.v)
    shells.attach('other', 'task-c', c.v)
    rmSync(work, { recursive: true })
    shells.check()
    expect(ptys.map(p => p.kill.mock.calls.length)).toEqual([0, 1, 0])
    expect(b.sent).toEqual([{ type: 'error', message: expect.stringContaining('folder') }])
    expect(b.closed).toEqual(['refused'])
    known['other::task-c'].status = 'done'
    shells.check()
    expect(c.closed).toEqual(['refused'])
    shells.killProject('lantern')
    expect(a.closed).toEqual(['refused'])
  })

  it('ends every shell on dispose and lets its views come back', () => {
    const a = view()
    shells.attach('lantern', 'task-a', a.v)
    shells.dispose()
    expect(ptys[0].kill).toHaveBeenCalledOnce()
    expect(a.closed).toEqual(['restart'])
    expect(a.sent).toEqual([])
  })
})

// a real login shell behind a real Orky server, all in a temp folder
describe('WS /ws/shell', () => {
  let root: string
  let cwDir: string
  let work: string
  let forge: ReturnType<typeof createForgeServer>
  let http: Server
  let port: number
  const saved = { SHELL: process.env.SHELL, HOME: process.env.HOME, FORGE_HOOK_TOKEN: process.env.FORGE_HOOK_TOKEN }

  const write = (project: string, dir: string, extra: Partial<CWSession>) => {
    mkdirSync(join(cwDir, 'sessions', project, dir), { recursive: true })
    writeFileSync(join(cwDir, 'sessions', project, dir, 'session.json'), JSON.stringify(session({ project, ...extra })))
  }
  const url = (dir: string, project = 'lantern') => `ws://127.0.0.1:${port}/ws/shell/${project}/${dir}`
  const open = async (dir: string) => {
    const ws = new WebSocket(url(dir))
    const messages: ShellServerMessage[] = []
    const closed = new Promise<number>(resolve => ws.on('close', resolve))
    ws.on('message', raw => messages.push(JSON.parse(raw.toString()) as ShellServerMessage))
    ws.on('error', () => {})
    await new Promise(resolve => ws.on('open', resolve))
    const text = () => messages.map(m => ('data' in m ? m.data : '')).join('')
    return { ws, messages, closed, text, type: (data: string) => ws.send(JSON.stringify({ type: 'input', data })) }
  }
  const status = (headers: Record<string, string>, target = url('task-a')) => new Promise<number>((resolve) => {
    const ws = new WebSocket(target, { headers })
    ws.on('upgrade', (res) => { resolve(res.statusCode ?? 0); ws.terminate() })
    ws.on('unexpected-response', (_req, res) => { resolve(res.statusCode ?? 0); ws.terminate() })
    ws.on('error', () => resolve(-1))
  })
  const post = (path: string, body: unknown) => forge.fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

  beforeAll(async () => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'orky-shell-ws-')))
    cwDir = join(root, 'cw')
    work = join(root, 'work')
    mkdirSync(join(cwDir, 'bin'), { recursive: true })
    mkdirSync(work)
    process.env.SHELL = '/bin/sh'
    process.env.HOME = root
    process.env.FORGE_HOOK_TOKEN = 'inherited-secret'
    // `project remove` empties the registry, everything else only succeeds
    writeFileSync(join(cwDir, 'bin/cw'), `#!/bin/sh\n[ "$1" = project ] && echo '{}' > '${join(cwDir, 'projects.json')}'\nexit 0\n`)
    chmodSync(join(cwDir, 'bin/cw'), 0o755)
    writeFileSync(join(cwDir, 'projects.json'), JSON.stringify({ lantern: { path: work, account: 'home', type: 'fullstack', registered: '2026-01-01T00:00:00Z' } }))
    for (const dir of ['task-a', 'task-b', 'task-c']) write('lantern', dir, { task: dir.slice(5), worktree: work })
    write('lantern', 'task-gone', { worktree: join(root, 'nowhere') })
    mkdirSync(join(root, 'data/session-envs'), { recursive: true })
    writeFileSync(join(root, 'data/session-envs/lantern__task-a.json'), JSON.stringify({ project: 'lantern', sessionDir: 'task-a', vars: { LANTERN_DB: 'own-database' } }))
    forge = createForgeServer({ dataDir: join(root, 'data'), cwDir })
    http = createServer((_req, res) => res.end())
    forge.attachTerminalWs(http)
    await new Promise<void>(resolve => http.listen(0, '127.0.0.1', resolve))
    port = (http.address() as AddressInfo).port
  })
  afterAll(async () => {
    forge.close()
    http.closeAllConnections()
    await new Promise(resolve => http.close(resolve))
    for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v
    rmSync(root, { recursive: true, force: true })
  })

  it("runs in the session's folder with its own variables, survives a reload and is no agent terminal", async () => {
    const a = await open('task-a')
    a.type('echo "[$PWD|$LANTERN_DB|$FORGE_HOOK_TOKEN|$0]"\r')
    await vi.waitFor(() => expect(a.text()).toMatch(/\[[^\]$]*\/work\|own-database\|\|/), 5000)
    const states = await (await forge.fetch('/api/cw/session-states')).json() as { states: object }
    expect(states.states).toEqual({})
    expect((await forge.fetch('/api/cw/screen/lantern/task-a')).status).toBe(404)
    a.type('KEPT=still-here\r')
    a.ws.close()
    await a.closed
    const b = await open('task-a')
    await vi.waitFor(() => expect(b.messages[0]?.type).toBe('scrollback'))
    b.type('echo "<$KEPT>"\r')
    await vi.waitFor(() => expect(b.text()).toContain('<still-here>'), 5000)
    b.type('exit 7\r')
    expect(await b.closed).toBe(REFUSED_CLOSE_CODE)
    expect(b.messages.at(-1)).toEqual({ type: 'exit', code: 7 })
  })

  it('refuses an unknown session and a missing folder', async () => {
    for (const dir of ['task-nobody', 'task-gone', '..%2F..%2Fx']) {
      const a = await open(dir)
      expect(await a.closed).toBe(REFUSED_CLOSE_CODE)
      expect(a.messages).toEqual([{ type: 'error', message: expect.any(String) }])
    }
  })

  it('passes the same checks as the terminal', async () => {
    expect(await status({})).toBe(101)
    expect(await status({ Origin: `http://127.0.0.1:${port}` })).toBe(101)
    expect(await status({ Origin: 'https://evil.example' })).toBe(-1)
    expect(await status({ Origin: 'http://127.0.0.1:8080' })).toBe(-1)
    expect(await status({ Host: 'evil.example' })).toBe(-1)
    expect(await status({ 'X-Forwarded-For': '100.64.0.9' })).toBe(-1)
  })

  it('survives a malformed frame and an oversized message', async () => {
    await new Promise<void>((resolve) => {
      const socket = netConnect(port, '127.0.0.1', () => socket.write(['GET /ws/shell/lantern/task-b HTTP/1.1', `Host: 127.0.0.1:${port}`, 'Connection: Upgrade', 'Upgrade: websocket', 'Sec-WebSocket-Version: 13', 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==', '', ''].join('\r\n')))
      socket.once('data', () => socket.write(Buffer.from([0x81, 0x00])))
      socket.on('close', () => resolve())
      socket.on('error', () => {})
    })
    const big = await open('task-b')
    big.type('x'.repeat(1024 * 1024 + 1))
    await big.closed
    expect(await status({}, url('task-b'))).toBe(101)
  })

  it('ends when the session is marked done, then when the project is removed with its page', async () => {
    const b = await open('task-b')
    const c = await open('task-c')
    b.type('echo pid=$$.\r')
    await vi.waitFor(() => expect(b.text()).toMatch(/pid=\d+\./), 5000)
    const pid = Number(/pid=(\d+)\./.exec(b.text())?.[1])
    expect((await post('/api/cw/done', { project: 'lantern', task: 'b', type: 'task' })).status).toBe(200)
    expect(await b.closed).toBe(REFUSED_CLOSE_CODE)
    await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow(), 5000)
    expect(c.ws.readyState).toBe(WebSocket.OPEN)

    const page = { rev: 0, goal: 'Light', brief: '', decisions: [], material: [] }
    const put = await forge.fetch('/api/cw/project-pages/lantern', { method: 'PUT', body: JSON.stringify(page) })
    expect(put.status).toBe(200)
    expect(await (await forge.fetch('/api/cw/repositories')).json()).toEqual({ repositories: {} })
    await post('/api/cw/delete-project', { project: 'lantern', deleteFiles: false })
    expect(await c.closed).toBe(REFUSED_CLOSE_CODE)
    expect((await forge.fetch('/api/cw/project-pages/lantern')).status).toBe(404)
    writeFileSync(join(cwDir, 'projects.json'), JSON.stringify({ lantern: { path: work, account: 'home', type: 'fullstack', registered: '2026-01-01T00:00:00Z' } }))
    expect(await (await forge.fetch('/api/cw/project-pages/lantern')).json()).toMatchObject({ rev: 0, goal: '' })
  })

  it('needs the token when Orky has one, and does not exist when Orky is shared', async () => {
    const TOKEN = 'shell-token-0123456789abcdef'
    const at = async (localOnly: boolean) => {
      mkdirSync(join(root, `data-${localOnly}`))
      const other = createForgeServer({ dataDir: join(root, `data-${localOnly}`), cwDir, localOnly, authToken: TOKEN })
      const s = createServer((_req, res) => res.end())
      other.attachTerminalWs(s)
      await new Promise<void>(resolve => s.listen(0, '127.0.0.1', resolve))
      const target = `ws://127.0.0.1:${(s.address() as AddressInfo).port}/ws/shell/lantern/task-c`
      const auth = { Authorization: `Bearer ${TOKEN}` }
      const seen = [await status({}, target), await status(auth, target)]
      const api = await Promise.all(['/api/cw/repositories', '/api/cw/project-pages/lantern'].map(async p => (await other.fetch(p, { headers: auth })).status))
      other.close()
      await new Promise(resolve => s.close(resolve))
      return { seen, api }
    }
    expect(await at(true)).toEqual({ seen: [401, 101], api: [200, 200] })
    expect(await at(false)).toEqual({ seen: [401, -1], api: [404, 404] })
  })
})
