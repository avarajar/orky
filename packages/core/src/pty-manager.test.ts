import { describe, it, expect, beforeEach, afterEach, beforeAll, afterAll, vi } from 'vitest'
import { PTYManager, launchCwd, slashLine } from './pty-manager.js'
import { StateTracker } from './session-state.js'
import type { CWSession } from './cw-types.js'
import { mkdirSync, writeFileSync, chmodSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const makeSession = (overrides?: Partial<CWSession>): CWSession => ({
  project: 'testproj',
  task: 'fix-bug',
  type: 'task',
  account: 'default',
  worktree: '/tmp/testproj/.tasks/fix-bug',
  notes: '/tmp/notes.md',
  status: 'active',
  created: '2026-04-01T00:00:00Z',
  last_opened: '2026-04-02T00:00:00Z',
  opens: 1,
  ...overrides
})

// buildLaunch runs `sh -c "cw …"`, which resolves cw from PATH. Put a fake
// one first so this never spawns the real, host-installed cw.
const FAKE_CW_DIR = join(import.meta.dirname, '../.test-fake-cw-pty-manager')
let originalPath: string | undefined

beforeAll(() => {
  mkdirSync(FAKE_CW_DIR, { recursive: true })
  writeFileSync(join(FAKE_CW_DIR, 'cw'), '#!/bin/sh\nexit 0\n')
  chmodSync(join(FAKE_CW_DIR, 'cw'), 0o755)
  originalPath = process.env.PATH
  process.env.PATH = `${FAKE_CW_DIR}:${originalPath ?? ''}`
})

afterAll(() => {
  process.env.PATH = originalPath
  rmSync(FAKE_CW_DIR, { recursive: true, force: true })
})

describe('PTYManager', () => {
  let manager: PTYManager

  beforeEach(() => {
    manager = new PTYManager()
  })

  afterEach(() => {
    manager.dispose()
  })

  it('creates a new PTY session', () => {
    const session = makeSession()
    const ptySession = manager.getOrCreate('testproj', 'task-fix-bug', session)
    expect(ptySession).toBeDefined()
    expect(ptySession.pty).toBeDefined()
    expect(ptySession.clients.size).toBe(0)
  })

  it('reports a session start once and its end on exit', async () => {
    const seen: Array<[string, string]> = []
    manager.onLifecycle = (event, session) => seen.push([event, session.harness ?? ''])
    const session = makeSession({ harness: 'codex' })
    manager.getOrCreate('testproj', 'task-fix-bug', session)
    manager.getOrCreate('testproj', 'task-fix-bug', session)
    expect(seen).toEqual([['started', 'codex']])
    manager.get('testproj::task-fix-bug')!.pty.kill()
    await vi.waitFor(() => expect(seen).toEqual([['started', 'codex'], ['ended', 'codex']]))
  })

  it('returns existing PTY session on second call', () => {
    const session = makeSession()
    const first = manager.getOrCreate('testproj', 'task-fix-bug', session)
    const second = manager.getOrCreate('testproj', 'task-fix-bug', session)
    expect(first).toBe(second)
  })

  it('tracks attached clients', () => {
    const session = makeSession()
    const ptySession = manager.getOrCreate('testproj', 'task-fix-bug', session)
    const fakeWs = { send: vi.fn(), close: vi.fn() }

    manager.attach('testproj::task-fix-bug', fakeWs)
    expect(ptySession.clients.size).toBe(1)

    manager.detach('testproj::task-fix-bug', fakeWs)
    expect(ptySession.clients.size).toBe(0)
  })

  it('PTY stays alive after detach', () => {
    const session = makeSession()
    const ptySession = manager.getOrCreate('testproj', 'task-fix-bug', session)
    const fakeWs = { send: vi.fn(), close: vi.fn() }

    manager.attach('testproj::task-fix-bug', fakeWs)
    manager.detach('testproj::task-fix-bug', fakeWs)

    expect(manager.has('testproj::task-fix-bug')).toBe(true)
  })

  it('kill removes PTY from map', () => {
    const session = makeSession()
    manager.getOrCreate('testproj', 'task-fix-bug', session)
    manager.kill('testproj::task-fix-bug')
    expect(manager.has('testproj::task-fix-bug')).toBe(false)
  })

  it('tracks the state of each PTY it spawns and forgets it on kill', () => {
    const states = new StateTracker()
    const tracked = new PTYManager(states)
    try {
      tracked.getOrCreate('testproj', 'task-fix-bug', makeSession({ harness: 'codex' }))
      expect(states.snapshot()['testproj::task-fix-bug']).toMatchObject({ state: 'working' })
      tracked.kill('testproj::task-fix-bug')
      expect(states.snapshot()['testproj::task-fix-bug']).toBeUndefined()
    } finally {
      tracked.dispose()
      states.dispose()
    }
  })

  it('kill forgets the state of a terminal that already exited', async () => {
    const states = new StateTracker()
    const tracked = new PTYManager(states)
    try {
      tracked.getOrCreate('testproj', 'task-fix-bug', makeSession({ harness: 'codex' }))
      tracked.get('testproj::task-fix-bug')!.pty.kill()
      await vi.waitFor(() => expect(states.snapshot()['testproj::task-fix-bug']).toMatchObject({ state: 'exited' }))
      expect(tracked.has('testproj::task-fix-bug')).toBe(false)
      tracked.kill('testproj::task-fix-bug')
      expect(states.snapshot()['testproj::task-fix-bug']).toBeUndefined()
    } finally {
      tracked.dispose()
      states.dispose()
    }
  })

  it('stores scrollback data', () => {
    const session = makeSession()
    const ptySession = manager.getOrCreate('testproj', 'task-fix-bug', session)
    expect(Array.isArray(ptySession.scrollback)).toBe(true)
  })

  it('starts a new task from the base branch Orky picked', () => {
    const session = makeSession({ project: 'myapp', task: 'fix-login', startBase: 'origin/feature/sourcing-plus' })
    const ptySession = manager.getOrCreate('myapp', 'task-fix-login', session)
    expect(ptySession.command).toContain("--base 'origin/feature/sourcing-plus'")
    // CW's own base_branch, on a session it already wrote, is not passed again
    const resumed = manager.getOrCreate('myapp', 'task-other', makeSession({ project: 'myapp', task: 'other', base_branch: 'origin/main' }))
    expect(resumed.command).not.toContain('--base')
  })

  it('builds correct command for task sessions', () => {
    const session = makeSession({ project: 'myapp', task: 'fix-login', account: 'work', workflow: 'bugfix' })
    const ptySession = manager.getOrCreate('myapp', 'task-fix-login', session)
    expect(ptySession.command).toContain("cw work 'myapp' 'fix-login'")
    expect(ptySession.command).toContain("--account 'work'")
    expect(ptySession.command).toContain("--workflow 'bugfix'")
  })

  it('builds correct command for review sessions', () => {
    const session = makeSession({ type: 'review', pr: '42', task: undefined })
    const ptySession = manager.getOrCreate('testproj', 'review-pr-42', session)
    expect(ptySession.command).toContain("cw review 'testproj' '42'")
  })

  it('passes source_url to CW for Linear tasks so CW uses Linear branchName', () => {
    const url = 'https://linear.app/team/issue/ENG-123-fix-auth-bug'
    const session = makeSession({
      project: 'myapp',
      task: 'ENG-123',
      source: 'linear',
      source_url: url,
      account: 'work',
    })
    const ptySession = manager.getOrCreate('myapp', 'task-ENG-123', session)
    expect(ptySession.command).toContain(`cw work 'myapp' '${url}'`)
  })

  it('passes GitHub PR URL to CW so its init_prompt fetches the PR and uses the correct branch', () => {
    const url = 'https://github.com/org/repo/pull/42'
    const session = makeSession({
      project: 'myapp',
      task: '42',
      source: 'github',
      source_url: url,
      account: 'work',
    })
    const ptySession = manager.getOrCreate('myapp', 'task-42', session)
    expect(ptySession.command).toContain(`cw work 'myapp' '${url}'`)
  })

  it('passes source_url to CW for review sessions so CW uses correct PR branch', () => {
    const url = 'https://github.com/org/repo/pull/42'
    const session = makeSession({
      type: 'review',
      task: undefined,
      pr: '42',
      source: 'github',
      source_url: url,
    })
    const ptySession = manager.getOrCreate('testproj', 'review-pr-42', session)
    expect(ptySession.command).toContain(`cw review 'testproj' '${url}'`)
  })

  it('falls back to pr number when source_url is absent for review sessions', () => {
    const session = makeSession({
      type: 'review',
      task: undefined,
      pr: '42',
    })
    const ptySession = manager.getOrCreate('testproj', 'review-pr-42', session)
    expect(ptySession.command).toContain("cw review 'testproj' '42'")
  })

  it('builds correct command for create sessions', () => {
    const session = makeSession({
      type: 'create',
      project: '__creating',
      task: 'my-saas',
      notes: 'A SaaS for team collaboration',
      account: 'work',
      worktree: '',
    })
    const ptySession = manager.getOrCreate('__creating', 'create-my-saas-123', session)
    expect(ptySession.command).toContain('cw create')
    expect(ptySession.command).toContain('my-saas')
    expect(ptySession.command).toContain('A SaaS for team collaboration')
    expect(ptySession.command).toContain('--team')
    expect(ptySession.command).toContain("--account 'work'")
  })

  it('quotes create args that can contain spaces or apostrophes', () => {
    const session = makeSession({
      type: 'create',
      project: '__creating',
      task: "jose's saas",
      notes: 'A SaaS',
      account: 'my work',
      worktree: '/Users/me/My Projects',
    })
    const ptySession = manager.getOrCreate('__creating', 'create-my-saas-456', session)
    expect(ptySession.command).toContain("--dir '/Users/me/My Projects'")
    expect(ptySession.command).toContain("--name 'jose'\\''s saas'")
    expect(ptySession.command).toContain("--account 'my work'")
  })

  it('quotes the task argument for work sessions', () => {
    const url = 'https://linear.app/team/issue/ENG-1?tab=a&b=c'
    const session = makeSession({ task: undefined, source_url: url })
    const ptySession = manager.getOrCreate('testproj', 'task-eng-1', session)
    expect(ptySession.command).toContain(`'${url}'`)
  })

  it('cleanup kills idle sessions', () => {
    vi.useFakeTimers()
    const session = makeSession()
    manager.getOrCreate('testproj', 'task-fix-bug', session)

    vi.advanceTimersByTime(31 * 60 * 1000)
    manager.cleanup()

    expect(manager.has('testproj::task-fix-bug')).toBe(false)
    vi.useRealTimers()
  })

  it('cleanup does NOT kill sessions with active clients', () => {
    vi.useFakeTimers()
    const session = makeSession()
    manager.getOrCreate('testproj', 'task-fix-bug', session)
    const fakeWs = { send: vi.fn(), close: vi.fn() }
    manager.attach('testproj::task-fix-bug', fakeWs)

    vi.advanceTimersByTime(31 * 60 * 1000)
    manager.cleanup()

    expect(manager.has('testproj::task-fix-bug')).toBe(true)
    vi.useRealTimers()
  })

  it('headless session survives cleanup until a client leaves', () => {
    vi.useFakeTimers()
    const key = 'testproj::task-fix-bug'
    const ptySession = manager.getOrCreate('testproj', 'task-fix-bug', makeSession(), { headless: true })
    expect(ptySession?.headless).toBe(true)

    vi.advanceTimersByTime(31 * 60 * 1000)
    manager.cleanup()
    expect(manager.has(key)).toBe(true)

    const fakeWs = { send: vi.fn(), close: vi.fn() }
    manager.attach(key, fakeWs)
    manager.detach(key, fakeWs)
    vi.advanceTimersByTime(31 * 60 * 1000)
    manager.cleanup()
    expect(manager.has(key)).toBe(false)
    vi.useRealTimers()
  })

  it('builds correct command for loop sessions with interval', () => {
    const session = makeSession({
      type: 'loop', task: 'watch-tests', sessionDir: 'loop-watch-tests',
      loop_prompt: 'run tests and fix breakage', loop_interval: '30m',
      account: 'work', model: 'sonnet', worktree: '/tmp/testproj',
    })
    const ptySession = manager.getOrCreate('testproj', 'loop-watch-tests', session)
    expect(ptySession.command).toContain("cw loop 'testproj' 'run tests and fix breakage'")
    expect(ptySession.command).toContain("--name 'watch-tests'")
    expect(ptySession.command).toContain("--every '30m'")
    expect(ptySession.command).toContain("--account 'work'")
    expect(ptySession.command).toContain("--model 'sonnet'")
  })

  it('builds loop command without --every when self-paced', () => {
    const session = makeSession({
      type: 'loop', task: 'triage', sessionDir: 'loop-triage',
      loop_prompt: 'triage new issues', loop_interval: '', account: '',
    })
    const ptySession = manager.getOrCreate('testproj', 'loop-triage', session)
    expect(ptySession.command).toContain("cw loop 'testproj' 'triage new issues' --name 'triage'")
    expect(ptySession.command).not.toContain('--every')
    expect(ptySession.command).not.toContain('--account')
  })

  it('escapes single quotes in loop prompts', () => {
    const session = makeSession({
      type: 'loop', task: 'quotes', sessionDir: 'loop-quotes',
      loop_prompt: "check the 'auth' module",
    })
    const ptySession = manager.getOrCreate('testproj', 'loop-quotes', session)
    expect(ptySession.command).toContain("'check the '\\''auth'\\'' module'")
  })
})

describe('launchCwd', () => {
  const home = '/Users/someone'
  const generalDir = join(import.meta.dirname, '../.test-general-cwd')
  afterAll(() => rmSync(generalDir, { recursive: true, force: true }))

  it('runs a session in its worktree when the folder exists', () => {
    expect(launchCwd(makeSession({ worktree: import.meta.dirname }), { home, generalDir })).toBe(import.meta.dirname)
  })

  // Claude Code started in the home folder reads Pictures, Music, /Volumes and other apps' data, and macOS asks
  // Orky.app for each of them
  it('runs a general session without a folder in its own folder, made on demand, not in the home folder', () => {
    rmSync(generalDir, { recursive: true, force: true })
    const cwd = launchCwd(makeSession({ type: 'general', project: '__general', worktree: '' }), { home, generalDir })
    expect(cwd).toBe(generalDir)
    expect(existsSync(generalDir)).toBe(true)
  })

  it('keeps the home folder for create and login sessions without a folder', () => {
    expect(launchCwd(makeSession({ type: 'create', worktree: '' }), { home, generalDir })).toBe(home)
    expect(launchCwd(makeSession({ type: 'login', worktree: '' }), { home, generalDir })).toBe(home)
  })

  it('falls back to the home folder without a general folder', () => {
    expect(launchCwd(makeSession({ type: 'general', worktree: '' }), { home, generalDir: null })).toBe(home)
  })
})

describe('slashLine', () => {
  it('takes a slash command with its arguments on one line', () => {
    expect(slashLine(' /kioku-search postgres retries ')).toBe('/kioku-search postgres retries')
    expect(slashLine('/kioku:kioku-evolve')).toBe('/kioku:kioku-evolve')
  })

  it('refuses what is not one, or would type more than one line', () => {
    expect(slashLine('kioku-search x')).toBeNull()
    expect(slashLine('/kioku-search x\rrm -rf ~')).toBeNull()
    expect(slashLine('/kioku-search x\u001b[A')).toBeNull()
    expect(slashLine('/ x')).toBeNull()
    expect(slashLine(`/a ${'x'.repeat(300)}`)).toBeNull()
    expect(slashLine(42)).toBeNull()
  })
})
