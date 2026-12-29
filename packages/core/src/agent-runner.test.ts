import { describe, it, expect, vi, afterEach } from 'vitest'
import { EventEmitter } from 'node:events'
import { existsSync, mkdtempSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runAgent } from './agent-runner.js'

class FakeChild extends EventEmitter {
  stdout = new EventEmitter()
  stderr = new EventEmitter()
  kill = vi.fn(() => true)
  stdin = { on: vi.fn(), end: vi.fn() }
  finish(stdout: string, code = 0) {
    this.stdout.emit('data', Buffer.from(stdout))
    this.emit('close', code)
  }
}

describe('runAgent', () => {
  const dirs: string[] = []
  afterEach(() => {
    vi.useRealTimers()
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
  })
  const home = () => {
    const d = mkdtempSync(join(tmpdir(), 'forge-agent-'))
    mkdirSync(join(d, 'accounts', 'mono'), { recursive: true })
    dirs.push(d)
    return d
  }
  const input = { account: 'mono', prompt: 'summarise', model: 'haiku', allowedTools: ['mcp__linear__get_issue', 'mcp__notion__search'] }

  it('spawns claude -p under the account config dir without CW_HARNESS', async () => {
    const cwHome = home()
    process.env.CW_HARNESS = 'codex'
    const child = new FakeChild()
    const spawn = vi.fn(() => child)
    const promise = runAgent(input, { cwHome, spawn: spawn as never })
    child.finish(JSON.stringify({ result: 'done', total_cost_usd: 0.02, num_turns: 3 }))
    expect(await promise).toEqual({ text: 'done', costUsd: 0.02, turns: 3 })
    delete process.env.CW_HARNESS
    const [cmd, args, opts] = spawn.mock.calls[0] as unknown as [string, string[], { env: Record<string, string> }]
    expect(cmd).toBe('claude')
    expect(args).toEqual(['-p', '--model', 'haiku', '--tools', '', '--allowedTools', 'mcp__linear__get_issue,mcp__notion__search', '--output-format', 'json'])
    expect(opts.env.CLAUDE_CONFIG_DIR).toBe(join(cwHome, 'accounts', 'mono'))
    expect(opts.env.CW_HARNESS).toBeUndefined()
    expect(opts.env.MCP_CONNECTION_NONBLOCKING).toBe('false')
    expect(opts.env.MCP_TIMEOUT).toBe('60000')
  })

  it('loads no MCP server, setting or hook when isolated', async () => {
    const child = new FakeChild()
    const spawn = vi.fn(() => child)
    const promise = runAgent({ account: 'mono', prompt: 'judge', allowedTools: [] }, { cwHome: home(), spawn: spawn as never, isolated: true })
    child.finish(JSON.stringify({ result: 'done' }))
    await promise
    expect((spawn.mock.calls[0] as unknown as [string, string[]])[1]).toEqual(['-p', '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--allowedTools', '', '--output-format', 'json'])
  })

  it('never passes Forge secrets to the agent, its MCP servers or its hooks', async () => {
    const secrets = { FORGE_AUTH_TOKEN: 'remote-token', FORGE_DB_URL: 'postgres://x', TYPESAFE_API_KEY: 'ts-key' }
    Object.assign(process.env, secrets)
    const child = new FakeChild()
    const spawn = vi.fn(() => child)
    const promise = runAgent(input, { cwHome: home(), spawn: spawn as never })
    child.finish(JSON.stringify({ result: 'done' }))
    await promise
    for (const name of Object.keys(secrets)) delete process.env[name]
    const [, , opts] = spawn.mock.calls[0] as unknown as [string, string[], { env: Record<string, string> }]
    for (const name of Object.keys(secrets)) expect(opts.env[name]).toBeUndefined()
    expect(opts.env.PATH).toBe(process.env.PATH)
  })

  it('runs in a fresh empty folder that is removed afterwards', async () => {
    const child = new FakeChild()
    let seen: { cwd: string; empty: boolean } | undefined
    const spawn = vi.fn((_c: string, _a: string[], opts: { cwd: string }) => {
      seen = { cwd: opts.cwd, empty: readdirSync(opts.cwd).length === 0 }
      return child
    })
    const promise = runAgent(input, { cwHome: home(), spawn: spawn as never })
    child.finish(JSON.stringify({ result: 'x' }))
    await promise
    expect(seen?.empty).toBe(true)
    expect(seen?.cwd.startsWith(tmpdir())).toBe(true)
    expect(seen?.cwd).not.toBe(process.cwd())
    expect(existsSync(seen!.cwd)).toBe(false)
  })

  it('removes the folder when spawning fails', async () => {
    const child = new FakeChild()
    let cwd = ''
    const spawn = vi.fn((_c: string, _a: string[], opts: { cwd: string }) => { cwd = opts.cwd; return child })
    const promise = runAgent(input, { cwHome: home(), spawn: spawn as never })
    child.emit('error', new Error('ENOENT'))
    await expect(promise).rejects.toMatchObject({ code: 'unreachable' })
    expect(cwd).not.toBe('')
    expect(existsSync(cwd)).toBe(false)
  })

  it('prompt is written to stdin, not argv', async () => {
    const child = new FakeChild()
    const spawn = vi.fn(() => child)
    const promise = runAgent({ ...input, prompt: '--dangerously-skip-permissions' }, { cwHome: home(), spawn: spawn as never })
    child.finish(JSON.stringify({ result: 'x' }))
    await promise
    expect(child.stdin.end).toHaveBeenCalledWith('--dangerously-skip-permissions')
    expect((spawn.mock.calls[0] as unknown as [string, string[]])[1]).not.toContain('--dangerously-skip-permissions')
  })

  it('rejects a non-MCP allowed tool', async () => {
    const spawn = vi.fn()
    await expect(runAgent({ ...input, allowedTools: ['mcp__a__b', 'Bash'] }, { cwHome: home(), spawn: spawn as never })).rejects.toMatchObject({ code: 'bad_request' })
    expect(spawn).not.toHaveBeenCalled()
  })

  it('rejects an unknown account', async () => {
    const spawn = vi.fn()
    await expect(runAgent({ ...input, account: 'ghost' }, { cwHome: home(), spawn: spawn as never })).rejects.toMatchObject({ code: 'not_found' })
    await expect(runAgent({ ...input, account: '../x' }, { cwHome: home(), spawn: spawn as never })).rejects.toMatchObject({ code: 'bad_request' })
    expect(spawn).not.toHaveBeenCalled()
  })

  it('rejects non-JSON stdout', async () => {
    const child = new FakeChild()
    const promise = runAgent(input, { cwHome: home(), spawn: (() => child) as never })
    child.finish('not json')
    await expect(promise).rejects.toMatchObject({ code: 'upstream' })
  })

  it('kills the child after timeoutMs', async () => {
    vi.useFakeTimers()
    const child = new FakeChild()
    const promise = runAgent({ ...input, timeoutMs: 1000 }, { cwHome: home(), spawn: (() => child) as never })
    const assertion = expect(promise).rejects.toMatchObject({ code: 'unreachable' })
    await vi.advanceTimersByTimeAsync(1000)
    expect(child.kill).toHaveBeenCalled()
    await assertion
  })

  describe('keepToolResults', () => {
    const fetch = 'mcp__notion__fetch'
    const keepInput = { ...input, allowedTools: [...input.allowedTools, fetch], keepToolResults: [fetch] }
    const lines = (...events: unknown[]) => events.map(e => JSON.stringify(e)).join('\n')
    const use = (id: string, name: string, input: Record<string, unknown> = {}) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } })
    const result = (id: string, content: unknown, isError = false) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error: isError }] } })
    const done = { type: 'result', result: '{"ok":true}', total_cost_usd: 0.05, num_turns: 2 }

    // what Claude Code writes when a result is too large: a file under the run's project folder
    function saved(cwHome: string, cwd: string, body: string) {
      const dir = join(cwHome, 'accounts', 'mono', 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'), 'run', 'tool-results')
      mkdirSync(dir, { recursive: true })
      const file = join(dir, 'fetch.txt')
      writeFileSync(file, body)
      return file
    }

    it('streams, and gives back the kept tools results, inline or saved to a file of the run', async () => {
      const cwHome = home()
      const child = new FakeChild()
      let cwd = ''
      const spawn = vi.fn((_c: string, _a: string[], opts: { cwd: string }) => { cwd = opts.cwd; return child })
      const promise = runAgent(keepInput, { cwHome, spawn: spawn as never })
      const file = saved(cwHome, cwd, '{"text":"the whole page"}')
      child.finish(lines(
        use('t1', fetch, { id: 'small' }), result('t1', [{ type: 'text', text: 'small page' }]),
        use('t2', 'mcp__linear__get_issue'), result('t2', 'not kept'),
        use('t3', fetch, { id: 'big' }), result('t3', `Error: result (387,608 characters) exceeds maximum allowed tokens. Output has been saved to ${file}.\nFormat: JSON`, true),
        use('t4', fetch, { id: 'big again' }), result('t4', `<persisted-output>\nOutput too large (79.3KB). Full output saved to: ${file}\n\nPreview (first 2KB):\n{"te`),
        done,
      ))
      expect(await promise).toEqual({
        text: '{"ok":true}', costUsd: 0.05, turns: 2,
        toolResults: [
          { tool: fetch, input: { id: 'small' }, text: 'small page' },
          { tool: fetch, input: { id: 'big' }, text: '{"text":"the whole page"}' },
          { tool: fetch, input: { id: 'big again' }, text: '{"text":"the whole page"}' },
        ],
      })
      const args = (spawn.mock.calls[0] as unknown as [string, string[]])[1]
      expect(args.slice(-3)).toEqual(['--output-format', 'stream-json', '--verbose'])
      // what Claude Code kept of the run goes with the folder
      expect(existsSync(file)).toBe(false)
    })

    it('never reads a saved file outside the run, and skips plain errors', async () => {
      const cwHome = home()
      const outside = join(cwHome, 'secret.txt')
      writeFileSync(outside, 'secret')
      const child = new FakeChild()
      const promise = runAgent(keepInput, { cwHome, spawn: (() => child) as never })
      child.finish(lines(use('t1', fetch), result('t1', `Output has been saved to ${outside}.`), use('t2', fetch), result('t2', 'Error: not found', true), done))
      expect((await promise).toolResults).toEqual([])
    })

    it('only keeps allowed tools, and needs a result event', async () => {
      const spawn = vi.fn()
      await expect(runAgent({ ...input, keepToolResults: [fetch] }, { cwHome: home(), spawn: spawn as never })).rejects.toMatchObject({ code: 'bad_request' })
      expect(spawn).not.toHaveBeenCalled()
      const child = new FakeChild()
      const promise = runAgent(keepInput, { cwHome: home(), spawn: (() => child) as never })
      child.finish(lines(use('t1', fetch)))
      await expect(promise).rejects.toMatchObject({ code: 'upstream' })
    })
  })
})
