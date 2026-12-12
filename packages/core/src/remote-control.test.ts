import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { TerminalScreen } from './terminal-screen.js'
import { findRemoteControlUrl, remoteControlProblem, remoteControlEchoes, remoteControlConfirmation } from './remote-control.js'
import { phoneSessionRoutes, type PhoneSessionDeps } from './phone-session-routes.js'

const fixture = async (name: string) => {
  const screen = new TerminalScreen()
  screen.write(readFileSync(join(import.meta.dirname, '__fixtures__', 'terminal', 'claude', name), 'utf8'))
  const text = await screen.read()
  screen.dispose()
  return text
}

// real output of Claude Code 2.1.346 signed in, after Enable Remote Control: session id zeroed, path scrubbed
const ACTIVE = 'remote-control.ansi'
const LINK = 'https://claude.ai/code/session_000000000000000000000000'
// what Claude Code 2.1.346 shows right after /remote-control, before the link
const CONFIRM = [
  '❯ /remote-control',
  '────────────────',
  '  Remote Control',
  '  Take this session with you and pick up right where you left off on any device. Open the Code tab in the Claude',
  '  mobile app, or visit claude.ai/code in a browser.',
  '  ❯ 1. Enable Remote Control  Opens a secure connection to claude.ai.',
  '    2. Never mind             You can always enable it later with /remote-control.',
  '  enter to confirm · esc to cancel',
].join('\n')
// real output of Claude Code 2.1.346 signed out, paths scrubbed
const SIGNED_OUT = 'remote-control-signed-out.ansi'

describe('findRemoteControlUrl', () => {
  it('reads the session link from real output', async () => {
    expect(findRemoteControlUrl(await fixture(ACTIVE))).toBe(LINK)
  })

  it('finds no link in the confirmation step', () => {
    expect(findRemoteControlUrl(CONFIRM)).toBeNull()
    expect(remoteControlConfirmation(CONFIRM)).toBe(true)
    expect(remoteControlConfirmation('❯ /remote-control\n')).toBe(false)
  })

  it('finds nothing on a screen without one', async () => {
    expect(findRemoteControlUrl(await fixture(SIGNED_OUT))).toBeNull()
    expect(findRemoteControlUrl(await fixture('turn-done.ansi'))).toBeNull()
    expect(findRemoteControlUrl('see https://claude.ai/settings and https://claude.ai/code')).toBeNull()
  })

  it('takes the last link, without trailing punctuation', () => {
    const screen = 'https://claude.ai/code/session_old\n⎿ Remote Control active: https://claude.ai/code/session_new.'
    expect(findRemoteControlUrl(screen)).toBe('https://claude.ai/code/session_new')
  })
})

describe('remoteControlProblem', () => {
  it('reads what Claude Code answered instead of a link', async () => {
    const screen = await fixture(SIGNED_OUT)
    expect(remoteControlEchoes(screen)).toBe(1)
    expect(remoteControlProblem(screen)).toBe('Remote Control requires a claude.ai subscription. Run claude auth login to sign in with your claude.ai account.')
  })

  it('is null while the command has no answer yet or answered with a link', async () => {
    expect(remoteControlProblem('❯ /remote-control\n')).toBeNull()
    expect(remoteControlProblem(await fixture(ACTIVE))).toBeNull()
    expect(remoteControlProblem(CONFIRM)).toBeNull()
    expect(remoteControlProblem(await fixture('turn-done.ansi'))).toBeNull()
  })
})

describe('POST /remote-control/:project/:sessionDir', () => {
  function setup(screens: string[], over: Partial<PhoneSessionDeps> = {}) {
    const typed: string[] = []
    let read = 0
    const deps: PhoneSessionDeps = {
      session: () => ({ harness: 'claude', account: 'work' }),
      state: () => ({ state: 'waiting', confidence: 1, since: 1, source: 'hook' }),
      // each typed line moves on to the next screen
      readScreen: async () => screens[Math.min(read++ && typed.length, screens.length - 1)],
      hasTerminal: () => true,
      write: () => true,
      typeLine: (_p, _s, text) => { typed.push(text); return true },
      transcript: () => null,
      ...over,
    }
    const app = phoneSessionRoutes(deps, { remoteControl: { pollMs: 5, timeoutMs: 200 } })
    return { post: () => app.request('/remote-control/app/task-1', { method: 'POST' }), typed }
  }

  it('reuses a link already on screen without typing', async () => {
    const { post, typed } = setup([await fixture(ACTIVE)])
    const res = await post()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ url: LINK, account: 'work' })
    expect(typed).toEqual([])
  })

  it('types /remote-control and waits for the link', async () => {
    const { post, typed } = setup([await fixture('turn-done.ansi'), await fixture(ACTIVE)])
    const res = await post()
    expect(res.status).toBe(200)
    expect(((await res.json()) as { url: string }).url).toBe(LINK)
    expect(typed).toEqual(['/remote-control'])
  })

  it('confirms Enable Remote Control once, then reads the link', async () => {
    const turnDone = await fixture('turn-done.ansi')
    const active = await fixture(ACTIVE)
    const typed: string[] = []
    const keys: string[] = []
    const app = phoneSessionRoutes({
      session: () => ({ harness: 'claude', account: 'work' }),
      state: () => ({ state: 'waiting', confidence: 1, since: 1, source: 'hook' }),
      readScreen: async () => (typed.length === 0 ? turnDone : keys.length === 0 ? CONFIRM : active),
      hasTerminal: () => true,
      write: (_k, data) => { keys.push(data); return true },
      typeLine: (_p, _s, text) => { typed.push(text); return true },
      transcript: () => null,
    }, { remoteControl: { pollMs: 5, timeoutMs: 200 } })
    const res = await app.request('/remote-control/app/task-1', { method: 'POST' })
    expect(res.status).toBe(200)
    expect(((await res.json()) as { url: string }).url).toBe(LINK)
    expect(keys).toEqual(['\r'])
  })

  it('passes on Claude Code\'s refusal as a 409', async () => {
    const { post } = setup([await fixture('turn-done.ansi'), await fixture(SIGNED_OUT)])
    const res = await post()
    expect(res.status).toBe(409)
    expect(((await res.json()) as { error: string }).error).toMatch(/^Remote Control requires a claude\.ai subscription/)
  })

  it('answers 409 when no link shows in time, so the phone does not read it as a sleeping Mac', async () => {
    const { post } = setup([await fixture('turn-done.ansi')])
    const res = await post()
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'Claude Code did not show a Remote Control link' })
  })

  it('answers 409 without a terminal or while busy, 400 for another harness', async () => {
    const screen = await fixture('turn-done.ansi')
    expect((await setup([screen], { hasTerminal: () => false }).post()).status).toBe(409)
    expect((await setup([screen], { state: () => ({ state: 'permission', confidence: 1, since: 1, source: 'hook' }) }).post()).status).toBe(409)
    expect((await setup([screen], { session: () => ({ harness: 'codex' }) }).post()).status).toBe(400)
  })
})
