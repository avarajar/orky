import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { TerminalScreen } from './terminal-screen.js'
import { findRemoteControlUrl, remoteControlProblem, remoteControlEchoes } from './remote-control.js'
import { phoneSessionRoutes, type PhoneSessionDeps } from './phone-session-routes.js'

const fixture = async (name: string) => {
  const screen = new TerminalScreen()
  screen.write(readFileSync(join(import.meta.dirname, '__fixtures__', 'terminal', 'claude', name), 'utf8'))
  const text = await screen.read()
  screen.dispose()
  return text
}

// PROVISIONAL: remote-control-provisional.ansi is made up. The real capture could not be made (the machine's
// default Claude Code config is not signed in to claude.ai), so the URL pattern is not yet proven by real output.
const PROVISIONAL = 'remote-control-provisional.ansi'
// real output of Claude Code 2.1.346 signed out, paths scrubbed
const SIGNED_OUT = 'remote-control-signed-out.ansi'

describe('findRemoteControlUrl', () => {
  it('reads the session link (provisional fixture)', async () => {
    expect(findRemoteControlUrl(await fixture(PROVISIONAL))).toBe('https://claude.ai/code/session_00000000000000000000000000')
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
    expect(remoteControlProblem(await fixture(PROVISIONAL))).toBeNull()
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
    const { post, typed } = setup([await fixture(PROVISIONAL)])
    const res = await post()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ url: 'https://claude.ai/code/session_00000000000000000000000000', account: 'work' })
    expect(typed).toEqual([])
  })

  it('types /remote-control and waits for the link', async () => {
    const { post, typed } = setup([await fixture('turn-done.ansi'), await fixture(PROVISIONAL)])
    const res = await post()
    expect(res.status).toBe(200)
    expect(((await res.json()) as { url: string }).url).toBe('https://claude.ai/code/session_00000000000000000000000000')
    expect(typed).toEqual(['/remote-control'])
  })

  it('passes on Claude Code\'s refusal as a 409', async () => {
    const { post } = setup([await fixture('turn-done.ansi'), await fixture(SIGNED_OUT)])
    const res = await post()
    expect(res.status).toBe(409)
    expect(((await res.json()) as { error: string }).error).toMatch(/^Remote Control requires a claude\.ai subscription/)
  })

  it('answers 504 when no link shows in time', async () => {
    const { post } = setup([await fixture('turn-done.ansi')])
    const res = await post()
    expect(res.status).toBe(504)
    expect(await res.json()).toEqual({ error: 'Claude Code did not show a Remote Control link' })
  })

  it('answers 409 without a terminal or while busy, 400 for another harness', async () => {
    const screen = await fixture('turn-done.ansi')
    expect((await setup([screen], { hasTerminal: () => false }).post()).status).toBe(409)
    expect((await setup([screen], { state: () => ({ state: 'permission', confidence: 1, since: 1, source: 'hook' }) }).post()).status).toBe(409)
    expect((await setup([screen], { session: () => ({ harness: 'codex' }) }).post()).status).toBe(400)
  })
})
