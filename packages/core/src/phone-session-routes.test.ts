import { describe, it, expect } from 'vitest'
import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import { TerminalScreen } from './terminal-screen.js'
import { phoneSessionRoutes, type PhoneSessionDeps } from './phone-session-routes.js'

const FIXTURE = join(import.meta.dirname, '__fixtures__', 'transcripts', 'session.jsonl')

function setup(over: Partial<PhoneSessionDeps> = {}) {
  const writes: Array<[string, string]> = []
  const typed: Array<[string, string, string]> = []
  const stopped: string[] = []
  const deps: PhoneSessionDeps = {
    session: () => ({ harness: 'claude', account: 'work' }),
    state: () => undefined,
    readScreen: async () => null,
    hasTerminal: () => true,
    write: (key, data) => { writes.push([key, data]); return true },
    typeLine: (project, sessionDir, text) => { typed.push([project, sessionDir, text]); return true },
    turnStopped: (key) => { stopped.push(key) },
    transcript: () => null,
    ...over,
  }
  const app = phoneSessionRoutes(deps, { interrupt: { pollMs: 1, timeoutMs: 60 } })
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) => app.request(path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) })
  return { app, post, writes, typed, stopped }
}

// the gateway puts this on everything a phone sends
const PHONE = { 'x-forge-device': 'phone-1' }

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
      const res = await post('/reply/app/task-1', { text }, PHONE)
      expect(res.status, text).toBe(400)
      expect(await res.json()).toEqual({ error: 'Shell lines (!) and slash commands (/) are not sent from the phone; use Open in Claude' })
    }
    expect(typed).toEqual([])
    expect((await post('/reply/app/task-1', { text: 'run it with ! and /tmp' }, PHONE)).status).toBe(200)
  })

  it('answers 400 for empty or long text and another harness', async () => {
    const { post, typed } = setup()
    expect((await post('/reply/app/task-1', { text: '   ' })).status).toBe(400)
    expect((await post('/reply/app/task-1', { text: 'x'.repeat(4001) }, PHONE)).status).toBe(400)
    expect((await post('/reply/app/task-1', {})).status).toBe(400)
    const codex = setup({ session: () => ({ harness: 'codex' }) })
    expect((await codex.post('/reply/app/task-1', { text: 'hi' })).status).toBe(400)
    expect([...typed, ...codex.typed]).toEqual([])
  })

  it('takes shell lines, paths and long text from the Mac, and keeps indentation', async () => {
    const { post, typed } = setup({ state: () => ({ state: 'waiting', confidence: 1, since: 1, source: 'hook' }) })
    for (const text of ['!ls', '/Users/demo/shot.png what is wrong?', 'x'.repeat(5000)]) expect((await post('/reply/app/task-1', { text })).status).toBe(200)
    await post('/reply/app/task-1', { text: 'if (a)\n\tb()' })
    expect(typed.at(-1)?.[2]).toBe('if (a)\n  b()')
    expect((await post('/reply/app/task-1', { text: 'x'.repeat(20_001) })).status).toBe(400)
  })
})

describe('menus: GET /permission and POST /choice', () => {
  const ask = readFileSync(join(import.meta.dirname, '__fixtures__', 'terminal', 'claude', 'ask-question.txt'), 'utf8')
  const asking = () => ({ state: 'permission' as const, confidence: 1, since: 1, source: 'hook', permission: { tool: 'AskUserQuestion' } })
  // a screen whose ❯ follows the arrow keys, as Claude Code's does
  const live = (stuck = false) => {
    const rows = ['Red', 'Green', 'Blue', 'Type something else']
    let at = 0
    const screen = () => ask.replace(/^ {2}❯ (\d)\./m, '    $1.').replace(new RegExp(`^ {4}(${at + 1})\\. ${rows[at]}$`, 'm'), `  ❯ $1. ${rows[at]}`)
    const write = (data: string) => {
      if (stuck) return
      for (const m of data.matchAll(/\x1b\[([AB])/g)) at = Math.min(rows.length - 1, Math.max(0, at + (m[1] === 'B' ? 1 : -1)))
    }
    return { screen, write }
  }

  it('GET /permission answers the menu when the prompt is not an Allow/Deny one', async () => {
    const { app } = setup({ state: asking, readScreen: async () => ask })
    const body = await (await app.request('/permission/app/task-1')).json() as { prompt: null; menu: { question: string; options: Array<{ label: string }> } }
    expect(body.prompt).toBeNull()
    expect(body.menu.question).toBe('Which colour do you prefer?')
    expect(body.menu.options.map(o => o.label)).toEqual(['Red', 'Green', 'Blue', 'Type something else'])
  })

  it('POST /choice moves to the option, checks the screen, then presses Enter', async () => {
    const term = live()
    const writes: string[] = []
    const { post } = setup({ state: asking, readScreen: async () => term.screen(), write: (_k, d) => { writes.push(d); term.write(d); return true } })
    const res = await post('/choice/app/task-1', { index: 2, label: 'Blue' })
    expect(res.status).toBe(200)
    expect(writes).toEqual(['\x1b[B\x1b[B', '\r'])
  })

  it('POST /choice presses nothing more when the selection does not land, and refuses a stale or typed option', async () => {
    const stuck = live(true)
    const writes: string[] = []
    const app = phoneSessionRoutes({
      session: () => ({ harness: 'claude' }), state: asking, readScreen: async () => stuck.screen(), hasTerminal: () => true,
      write: (_k, d) => { writes.push(d); return true }, typeLine: () => true, transcript: () => null,
    }, { choice: { pollMs: 5, timeoutMs: 30 } })
    const post = (body: unknown) => app.request('/choice/app/task-1', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    expect((await post({ index: 1, label: 'Green' })).status).toBe(409)
    expect(writes).toEqual(['\x1b[B'])
    writes.length = 0
    expect((await post({ index: 1, label: 'Purple' })).status).toBe(409)
    expect((await post({ index: 3, label: 'Type something else' })).status).toBe(409)
    expect((await post({ index: 'x' })).status).toBe(400)
    expect(writes).toEqual([])
  })
})

describe('POST /interrupt/:project/:sessionDir', () => {
  const working = () => ({ state: 'working' as const, confidence: 1, since: 1, source: 'hook' })
  const rule = '─'.repeat(40)
  const screen = (above: string, prompt = '') => `${above}\n${rule}\n❯ ${prompt}\n${rule}\n  auto mode on`
  const RUNNING = screen('❯ do it\n✻ Slithering… (3s · ↓ 106 tokens)')
  const STOPPED = '⎿  Interrupted · What should Claude do instead?'
  // each read after the first shows the next screen, and the last one stays
  const reads = (...screens: string[]) => async () => (screens.length > 1 ? screens.shift()! : screens[0])

  it('sends one Esc and answers once the turn is marked as interrupted, leaving the prompt alone', async () => {
    const { post, writes, stopped } = setup({ state: working, readScreen: reads(RUNNING, RUNNING, screen(STOPPED, 'typed before')) })
    const res = await post('/interrupt/app/task-1', {})
    expect(await res.json()).toEqual({ ok: true, restored: null })
    expect(writes).toEqual([['app::task-1', '\x1b']])
    expect(stopped).toEqual([])
  })

  it('counts as stopped when a queued message starts right after', async () => {
    const { post } = setup({ state: working, readScreen: reads(RUNNING, `${STOPPED}\n${RUNNING}`) })
    expect((await post('/interrupt/app/task-1', {})).status).toBe(200)
  })

  it('clears a message Claude Code put back in its prompt and answers it', async () => {
    const { post, writes, stopped } = setup({ state: working, readScreen: reads(RUNNING, screen('', 'first line\n  second line')) })
    expect(await (await post('/interrupt/app/task-1', {})).json()).toEqual({ ok: true, restored: 'first line\nsecond line' })
    expect(writes.map(w => w[1])).toEqual(['\x1b', '\x03'])
    expect(stopped).toEqual(['app::task-1'])
  })

  it('does not press Ctrl+C when nothing came back', async () => {
    const { post, writes } = setup({ state: working, readScreen: reads(RUNNING, screen('⏺ Done')) })
    expect(await (await post('/interrupt/app/task-1', {})).json()).toEqual({ ok: true, restored: null })
    expect(writes).toHaveLength(1)
  })

  it('says so when it keeps working', async () => {
    expect((await setup({ state: working, readScreen: reads(RUNNING) }).post('/interrupt/app/task-1', {})).status).toBe(409)
  })

  it('is fine with a turn that ended before the press, and writes nothing', async () => {
    const { post, writes } = setup({ readScreen: reads(screen('⏺ Done')) })
    expect(await (await post('/interrupt/app/task-1', {})).json()).toEqual({ ok: true, restored: null })
    expect(writes).toEqual([])
  })

  it('stops a turn its screen shows running, whatever the state says', async () => {
    const { post, writes } = setup({ readScreen: reads(RUNNING, screen(STOPPED)) })
    expect((await post('/interrupt/app/task-1', {})).status).toBe(200)
    expect(writes).toEqual([['app::task-1', '\x1b']])
  })

  it('writes nothing in a permission, without a terminal or on another harness', async () => {
    for (const over of [{ state: inPermission }, { state: working, hasTerminal: () => false }, { state: working, session: () => ({ harness: 'codex' }) }]) {
      const { post, writes } = setup(over)
      expect((await post('/interrupt/app/task-1', {})).status).toBeGreaterThanOrEqual(400)
      expect(writes).toEqual([])
    }
  })
})
