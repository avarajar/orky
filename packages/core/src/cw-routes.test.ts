import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { Hono } from 'hono'
import type { AutoApprove } from './auto-approve.js'
import type { SessionUpdates } from './session-updates.js'
import { cwRoutes, cwDoneTimeoutMessage } from './cw-routes.js'
import { tailOutput } from './output.js'
import { CWReader } from './cw-reader.js'
import { LoginManager } from './login-manager.js'
import { mkdirSync, mkdtempSync, writeFileSync, rmSync, existsSync, readFileSync, chmodSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import type { Runner } from './task-review.js'
import type { TaskReviewState } from './cw-types.js'
import type { DetectedEditor } from './editors.js'
import { GeneralSessions } from './general-sessions.js'
import { noteLaunch, recentLaunch } from './cw-start.js'
import { makeFixtureRepo, type FixtureRepo } from './test-git.js'

const TEST_CW = join(import.meta.dirname, '../.test-cw-routes')

describe('CW Routes', () => {
  let app: Hono

  beforeAll(() => {
    mkdirSync(join(TEST_CW, 'sessions/testproj/task-mytask'), { recursive: true })
    mkdirSync(join(TEST_CW, 'accounts/default'), { recursive: true })
    mkdirSync(join(TEST_CW, 'bin'), { recursive: true })

    // resolveCwBin falls back to PATH when bin/cw is missing, which would
    // otherwise spawn the real cw on the host running these tests.
    writeFileSync(join(TEST_CW, 'bin/cw'), '#!/bin/sh\nexit 0\n')
    chmodSync(join(TEST_CW, 'bin/cw'), 0o755)

    writeFileSync(join(TEST_CW, 'projects.json'), JSON.stringify({
      testproj: { path: '/tmp/testproj', account: 'default', type: 'fullstack', registered: '2026-01-01T00:00:00Z' }
    }))

    writeFileSync(join(TEST_CW, 'config.yaml'), 'default_account: default\n')

    writeFileSync(join(TEST_CW, 'sessions/testproj/task-mytask/session.json'), JSON.stringify({
      project: 'testproj', task: 'mytask', type: 'task', account: 'default',
      worktree: '/tmp/testproj/.tasks/mytask', notes: join(TEST_CW, 'sessions/testproj/task-mytask/TASK_NOTES.md'),
      status: 'active', created: '2026-04-01T10:00:00Z', last_opened: '2026-04-02T15:00:00Z', opens: 2
    }))

    writeFileSync(join(TEST_CW, 'sessions/testproj/task-mytask/TASK_NOTES.md'), '# My Task\nSome notes')

    // Loop session read from disk without a `worktree` field (CW omits it).
    // Regression fixture for the git-route worktree guard.
    mkdirSync(join(TEST_CW, 'sessions/testproj/loop-noworktree'), { recursive: true })
    writeFileSync(join(TEST_CW, 'sessions/testproj/loop-noworktree/session.json'), JSON.stringify({
      project: 'testproj', task: 'noworktree', type: 'loop', status: 'active',
      account: 'default', notes: '', created: '2026-07-01T00:00:00Z',
      last_opened: '2026-07-01T00:00:00Z', opens: 1
    }))

    const reader = new CWReader(TEST_CW)
    app = new Hono()
    app.route('/api/cw', cwRoutes(reader))
  })

  afterAll(() => {
    rmSync(TEST_CW, { recursive: true, force: true })
  })

  it('serves a session\'s updates: list, counts, seen and send', async () => {
    const calls: string[] = []
    const fake = {
      counts: () => ({ 'testproj::task-mytask': 1 }),
      statuses: () => ({ 'testproj::task-mytask': 'In Progress' }),
      view: () => ({ sources: [], items: [{ id: 'linear:a', state: 'new' }] }),
      check: async () => { calls.push('check') },
      markSeen: (_p: string, _s: string, ids: string[] | 'all') => { calls.push(`seen:${String(ids)}`); return 1 },
      send: (_p: string, _s: string, id: string) => (id === 'live' ? 'sent' : id === 'dead' ? 'no_terminal' : 'unknown'),
    }
    const uapp = new Hono()
    uapp.route('/api/cw', cwRoutes(new CWReader(TEST_CW), { updates: fake as unknown as SessionUpdates }))
    expect(await (await uapp.request('/api/cw/updates')).json()).toEqual({ counts: { 'testproj::task-mytask': 1 }, statuses: { 'testproj::task-mytask': 'In Progress' } })
    expect((await uapp.request('/api/cw/updates/testproj/nope')).status).toBe(404)
    expect(await (await uapp.request('/api/cw/updates/testproj/task-mytask?fresh=1')).json()).toEqual({ sources: [], items: [{ id: 'linear:a', state: 'new' }] })
    const post = (path: string, body: unknown) => uapp.request(`/api/cw/updates/testproj/task-mytask/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    expect((await post('seen', { ids: ['linear:a'] })).status).toBe(200)
    expect((await post('seen', { all: true })).status).toBe(200)
    expect((await post('seen', { ids: [1] })).status).toBe(400)
    expect(calls).toEqual(['check', 'seen:linear:a', 'seen:all'])
    expect((await post('send', { id: 'live' })).status).toBe(200)
    expect((await post('send', { id: 'dead' })).status).toBe(409)
    expect((await post('send', { id: 'gone' })).status).toBe(404)
    expect((await post('send', {})).status).toBe(400)
  })

  it('GET /api/cw/projects returns projects', async () => {
    const res = await app.request('/api/cw/projects')
    expect(res.status).toBe(200)
    const body = await res.json() as Record<string, unknown>
    expect(body.testproj).toBeDefined()
  })

  it('GET /api/cw/spaces returns sessions', async () => {
    const res = await app.request('/api/cw/spaces')
    expect(res.status).toBe(200)
    const body = await res.json() as unknown[]
    expect(body.length).toBeGreaterThan(0)
  })

  describe('general sessions in /spaces', () => {
    const general = new GeneralSessions()
    const make = (project: string, dir: string, last: string) => ({
      project, type: 'general', account: 'default', workflow: '', worktree: '/tmp', notes: '',
      status: 'active', created: last, last_opened: last, opens: 0, sessionDir: dir,
    })
    let gapp: Hono

    beforeAll(() => {
      general.remember('testproj::general-default-1', make('testproj', 'general-default-1', '2026-05-01T00:00:00Z'))
      general.remember('__general::general-default-2', make('__general', 'general-default-2', '2026-05-02T00:00:00Z'))
      gapp = new Hono()
      gapp.route('/api/cw', cwRoutes(new CWReader(TEST_CW), { general }))
    })

    it('GET /spaces includes a remembered general session', async () => {
      const body = await (await gapp.request('/api/cw/spaces')).json() as { sessionDir: string }[]
      const dirs = body.map((s) => s.sessionDir)
      expect(dirs).toContain('general-default-2')
      expect(dirs).toContain('task-mytask')
      expect(dirs.indexOf('general-default-2')).toBeLessThan(dirs.indexOf('task-mytask'))
    })

    it('POST /done for a general session kills it and drops it from /spaces', async () => {
      const kill = vi.fn()
      const app2 = new Hono()
      app2.route('/api/cw', cwRoutes(new CWReader(TEST_CW), { general, killSession: kill }))
      general.remember('testproj::general-default-3', make('testproj', 'general-default-3', '2026-05-03T00:00:00Z'))
      const res = await app2.request('/api/cw/done', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ project: 'testproj', task: '', type: 'general', sessionDir: 'general-default-3' }),
      })
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ ok: true })
      expect(kill).toHaveBeenCalledWith('testproj::general-default-3')
      const body = await (await app2.request('/api/cw/spaces')).json() as { sessionDir: string }[]
      expect(body.map((s) => s.sessionDir)).not.toContain('general-default-3')
    })

    it("GET /spaces?project=x includes only x's general sessions", async () => {
      const body = await (await gapp.request('/api/cw/spaces?project=testproj')).json() as { sessionDir: string }[]
      const dirs = body.map((s) => s.sessionDir)
      expect(dirs).toContain('general-default-1')
      expect(dirs).not.toContain('general-default-2')
    })
  })

  it('GET /api/cw/spaces?project=testproj filters', async () => {
    const res = await app.request('/api/cw/spaces?project=testproj')
    const body = await res.json() as { project: string }[]
    expect(body.every(s => s.project === 'testproj')).toBe(true)
  })

  it('GET /api/cw/session/testproj/task-mytask returns session', async () => {
    const res = await app.request('/api/cw/session/testproj/task-mytask')
    expect(res.status).toBe(200)
    const body = await res.json() as { task: string }
    expect(body.task).toBe('mytask')
  })

  it('GET /api/cw/notes/testproj/task-mytask returns notes', async () => {
    const res = await app.request('/api/cw/notes/testproj/task-mytask')
    expect(res.status).toBe(200)
    const body = await res.json() as { content: string }
    expect(body.content).toContain('My Task')
  })

  it('GET /api/cw/accounts returns account list', async () => {
    const res = await app.request('/api/cw/accounts')
    expect(res.status).toBe(200)
    const body = await res.json() as string[]
    expect(body).toContain('default')
  })

  it('GET /api/cw/session/testproj/nonexistent returns 404', async () => {
    const res = await app.request('/api/cw/session/testproj/nonexistent')
    expect(res.status).toBe(404)
  })

  it('GET /api/cw/session answers a session launched headless before CW writes it', async () => {
    noteLaunch('testproj::task-launched', { project: 'testproj', type: 'work', task: 'launched', account: 'default', workflow: '', worktree: '', notes: '', status: 'active', created: '', last_opened: '', opens: 0, sessionDir: 'task-launched' })
    const res = await app.request('/api/cw/session/testproj/task-launched')
    expect(res.status).toBe(200)
    expect((await res.json() as { task: string }).task).toBe('launched')
  })

  it('GET /api/cw/spaces lists a session launched headless before CW writes it, once', async () => {
    const launched = (task: string, project = 'testproj') => ({ project, type: 'work', task, account: 'default', workflow: '', worktree: '', notes: '', status: 'active', created: '', last_opened: new Date().toISOString(), opens: 0, sessionDir: `task-${task}` })
    noteLaunch('testproj::task-fromphone', launched('fromphone'))
    noteLaunch('testproj::task-mytask', launched('mytask'))
    noteLaunch('other::task-elsewhere', launched('elsewhere', 'other'))
    const dirs = (await (await app.request('/api/cw/spaces')).json() as { sessionDir: string }[]).map(s => s.sessionDir)
    expect(dirs).toContain('task-fromphone')
    expect(dirs.filter(d => d === 'task-mytask')).toHaveLength(1)
    const only = (await (await app.request('/api/cw/spaces?project=testproj')).json() as { sessionDir: string }[]).map(s => s.sessionDir)
    expect(only).not.toContain('task-elsewhere')
  })

  it('forgets a headless launch after 15 minutes', () => {
    const at = Date.now()
    noteLaunch('testproj::task-old', { project: 'testproj', type: 'work', task: 'old', account: 'default', workflow: '', worktree: '', notes: '', status: 'active', created: '', last_opened: '', opens: 0, sessionDir: 'task-old' }, at)
    expect(recentLaunch('testproj::task-old', at + 60_000)?.task).toBe('old')
    expect(recentLaunch('testproj::task-old', at + 16 * 60_000)).toBeUndefined()
  })

  it('POST /api/cw/accounts rejects empty name', async () => {
    const res = await app.request('/api/cw/accounts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '' })
    })
    expect(res.status).toBe(400)
    const body = await res.json() as { ok: boolean; error: string }
    expect(body.ok).toBe(false)
    expect(body.error).toContain('required')
  })

  it('POST /api/cw/accounts rejects invalid characters', async () => {
    const res = await app.request('/api/cw/accounts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'bad account!' })
    })
    expect(res.status).toBe(400)
    const body = await res.json() as { ok: boolean; error: string }
    expect(body.ok).toBe(false)
  })

  it('POST /api/cw/accounts rejects name starting with hyphen', async () => {
    const res = await app.request('/api/cw/accounts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '-bad' })
    })
    expect(res.status).toBe(400)
  })

  it('POST /api/cw/accounts rejects duplicate account', async () => {
    const res = await app.request('/api/cw/accounts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'default' })
    })
    expect(res.status).toBe(409)
    const body = await res.json() as { ok: boolean; error: string }
    expect(body.ok).toBe(false)
    expect(body.error).toContain('already exists')
  })

  it('POST /api/cw/start with type=create returns session with type "create"', async () => {
    const res = await app.request('/api/cw/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'create',
        project: 'my-new-app',
        description: 'A SaaS for team collaboration',
        account: 'default',
      })
    })
    expect(res.status).toBe(200)
    const body = await res.json() as { ok: boolean; session: { type: string; task: string; notes: string; project: string } }
    expect(body.ok).toBe(true)
    expect(body.session.type).toBe('create')
    expect(body.session.task).toBe('my-new-app')
    expect(body.session.notes).toBe('A SaaS for team collaboration')
    expect(body.session.project).toBe('__creating')
  })

  it('DELETE /api/cw/accounts/:name removes account directory', async () => {
    const accountDir = join(TEST_CW, 'accounts/todelete')
    mkdirSync(accountDir, { recursive: true })
    writeFileSync(join(accountDir, 'meta.json'), '{}')

    const res = await app.request('/api/cw/accounts/todelete', { method: 'DELETE' })
    expect(res.status).toBe(200)
    const body = await res.json() as { ok: boolean }
    expect(body.ok).toBe(true)

    const { existsSync } = await import('node:fs')
    expect(existsSync(accountDir)).toBe(false)
  })

  it('DELETE /api/cw/accounts/:name returns 404 for unknown account', async () => {
    const res = await app.request('/api/cw/accounts/doesnotexist', { method: 'DELETE' })
    expect(res.status).toBe(404)
    const body = await res.json() as { ok: boolean }
    expect(body.ok).toBe(false)
  })

  it('POST /api/cw/start with Linear URL sets source and source_url', async () => {
    const url = 'https://linear.app/team/issue/ENG-123-fix-auth-bug'
    const res = await app.request('/api/cw/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'dev', project: 'testproj', task: url })
    })
    expect(res.status).toBe(200)
    const body = await res.json() as { ok: boolean; session: { source: string; source_url: string; task: string } }
    expect(body.ok).toBe(true)
    expect(body.session.source).toBe('linear')
    expect(body.session.source_url).toBe(url)
    expect(body.session.task).toBe('ENG-123')
  })

  it('POST /api/cw/start with GitHub PR URL sets source/source_url, task is PR number', async () => {
    const url = 'https://github.com/org/repo/pull/42'
    const res = await app.request('/api/cw/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'dev', project: 'testproj', task: url })
    })
    expect(res.status).toBe(200)
    const body = await res.json() as { ok: boolean; session: { source: string; source_url: string; task: string } }
    expect(body.ok).toBe(true)
    expect(body.session.source).toBe('github')
    expect(body.session.source_url).toBe(url)
    expect(body.session.task).toBe('42')
  })

  it('POST /api/cw/start with GitHub PR URL for review extracts PR number', async () => {
    const url = 'https://github.com/org/repo/pull/42'
    const res = await app.request('/api/cw/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'review', project: 'testproj', task: url })
    })
    expect(res.status).toBe(200)
    const body = await res.json() as { ok: boolean; session: { source: string; source_url: string; pr: string } }
    expect(body.ok).toBe(true)
    expect(body.session.source).toBe('github')
    expect(body.session.source_url).toBe(url)
    expect(body.session.pr).toBe('42')
  })

  it('POST /api/cw/start pre-writes description to TASK_NOTES.md', async () => {
    const res = await app.request('/api/cw/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'dev',
        project: 'testproj',
        task: 'desc-test',
        description: 'Fix the broken auth flow',
      })
    })
    expect(res.status).toBe(200)
    const notesPath = join(TEST_CW, 'sessions/testproj/task-desc-test/TASK_NOTES.md')
    expect(existsSync(notesPath)).toBe(true)
    const content = readFileSync(notesPath, 'utf-8')
    expect(content).toContain('## Description')
    expect(content).toContain('Fix the broken auth flow')
    expect(content).toContain('**Project:** testproj')
  })

  it('POST /api/cw/start without description does not pre-write TASK_NOTES.md', async () => {
    const res = await app.request('/api/cw/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'dev',
        project: 'testproj',
        task: 'no-desc-test',
      })
    })
    expect(res.status).toBe(200)
    const notesPath = join(TEST_CW, 'sessions/testproj/task-no-desc-test/TASK_NOTES.md')
    expect(existsSync(notesPath)).toBe(false)
  })

  it('POST /api/cw/move-project moves project to existing account', async () => {
    mkdirSync(join(TEST_CW, 'accounts/work'), { recursive: true })

    const res = await app.request('/api/cw/move-project', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ project: 'testproj', toAccount: 'work' })
    })
    expect(res.status).toBe(200)
    const body = await res.json() as { ok: boolean }
    expect(body.ok).toBe(true)

    const projects = JSON.parse(readFileSync(join(TEST_CW, 'projects.json'), 'utf-8')) as Record<string, { account: string }>
    expect(projects.testproj.account).toBe('work')

    // restore for other tests
    writeFileSync(join(TEST_CW, 'projects.json'), JSON.stringify({
      testproj: { path: '/tmp/testproj', account: 'default', type: 'fullstack', registered: '2026-01-01T00:00:00Z' }
    }))
  })

  it('POST /api/cw/move-project returns 409 when already in target account', async () => {
    const res = await app.request('/api/cw/move-project', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ project: 'testproj', toAccount: 'default' })
    })
    expect(res.status).toBe(409)
    const body = await res.json() as { ok: boolean; error: string }
    expect(body.ok).toBe(false)
    expect(body.error).toContain('already in account')
  })

  it('POST /api/cw/move-project returns 404 for unknown project', async () => {
    const res = await app.request('/api/cw/move-project', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ project: 'nonexistent', toAccount: 'default' })
    })
    expect(res.status).toBe(404)
    const body = await res.json() as { ok: boolean }
    expect(body.ok).toBe(false)
  })

  it('POST /api/cw/move-project returns 404 for unknown target account', async () => {
    const res = await app.request('/api/cw/move-project', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ project: 'testproj', toAccount: 'nosuchaccount' })
    })
    expect(res.status).toBe(404)
    const body = await res.json() as { ok: boolean; error: string }
    expect(body.ok).toBe(false)
    expect(body.error).toContain('does not exist')
  })

  it('POST /api/cw/move-project returns 400 for missing fields', async () => {
    const res = await app.request('/api/cw/move-project', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ project: 'testproj' })
    })
    expect(res.status).toBe(400)
    const body = await res.json() as { ok: boolean }
    expect(body.ok).toBe(false)
  })

  it('POST /api/cw/start with type=create requires project name', async () => {
    const res = await app.request('/api/cw/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'create', description: 'No name given' })
    })
    expect(res.status).toBe(400)
    const body = await res.json() as { ok: boolean; error: string }
    expect(body.ok).toBe(false)
  })

  it('POST /api/cw/start with type=loop returns loop session', async () => {
    const res = await app.request('/api/cw/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'loop', project: 'testproj',
        loopPrompt: 'Run the Test suite & fix breakage!', loopInterval: '30m',
        account: 'default',
      }),
    })
    expect(res.status).toBe(200)
    const body = await res.json() as { ok: boolean; session: Record<string, unknown> }
    expect(body.ok).toBe(true)
    expect(body.session.type).toBe('loop')
    expect(body.session.loop_prompt).toBe('Run the Test suite & fix breakage!')
    expect(body.session.loop_interval).toBe('30m')
    // slug: lowercased, non-alphanumerics collapsed to hyphens, sliced to 30 chars, hyphens trimmed
    expect(body.session.sessionDir).toBe('loop-run-the-test-suite-fix-breakag')
    expect(body.session.task).toBe('run-the-test-suite-fix-breakag')
    expect(body.session.worktree).toBe('/tmp/testproj')
  })

  it('POST /api/cw/start type=loop uses explicit name as slug', async () => {
    const res = await app.request('/api/cw/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'loop', project: 'testproj', loopPrompt: 'babysit PRs', name: 'pr-babysitter' }),
    })
    const body = await res.json() as { session: Record<string, unknown> }
    expect(body.session.sessionDir).toBe('loop-pr-babysitter')
    expect(body.session.loop_interval).toBe('')
  })

  it('POST /api/cw/start type=loop rejects empty prompt', async () => {
    const res = await app.request('/api/cw/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'loop', project: 'testproj', loopPrompt: '   ' }),
    })
    expect(res.status).toBe(400)
  })

  it('POST /api/cw/start type=loop rejects bad interval', async () => {
    const res = await app.request('/api/cw/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'loop', project: 'testproj', loopPrompt: 'x y z', loopInterval: '99x' }),
    })
    expect(res.status).toBe(400)
  })

  it('POST /api/cw/start type=loop rejects duplicate active loop', async () => {
    mkdirSync(join(TEST_CW, 'sessions/testproj/loop-dupe'), { recursive: true })
    writeFileSync(join(TEST_CW, 'sessions/testproj/loop-dupe/session.json'), JSON.stringify({
      project: 'testproj', task: 'dupe', type: 'loop', account: 'default',
      worktree: '', notes: '', status: 'active',
      created: '2026-07-01T00:00:00Z', last_opened: '2026-07-01T00:00:00Z', opens: 1,
    }))
    const res = await app.request('/api/cw/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'loop', project: 'testproj', loopPrompt: 'whatever', name: 'dupe' }),
    })
    expect(res.status).toBe(409)
  })

  it('POST /api/cw/start type=loop rejects invalid explicit name', async () => {
    for (const bad of ['UPPER', '!!!', 'x/../../evil', '-lead', 'trail-']) {
      const res = await app.request('/api/cw/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'loop', project: 'testproj', loopPrompt: 'whatever', name: bad }),
      })
      expect(res.status).toBe(400)
    }
  })

  it('GET /api/cw/git/status for a worktree-less loop session returns empty output, not the server repo\'s git state', async () => {
    const res = await app.request('/api/cw/git/status/testproj/loop-noworktree')
    expect(res.status).toBe(200)
    const body = await res.json() as { output: string }
    expect(body.output).toBe('')
  })

  describe('session paths from the request', () => {
    it('refuses to delete a project whose name climbs out of the sessions folder', async () => {
      for (const project of ['..', '../..', 'a/../..']) {
        const res = await app.request('/api/cw/delete-project', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ project, deleteFiles: false }),
        })
        expect(res.status).toBe(400)
      }
      expect(existsSync(join(TEST_CW, 'sessions/testproj/task-mytask/session.json'))).toBe(true)
    })

    it('does not read a session.json outside the sessions folder', async () => {
      mkdirSync(join(TEST_CW, 'outside/s'), { recursive: true })
      writeFileSync(join(TEST_CW, 'outside/s/session.json'), JSON.stringify({
        project: 'x', type: 'task', account: 'default', worktree: tmpdir(), notes: '', status: 'active',
        created: '2026-01-01T00:00:00Z', last_opened: '2026-01-01T00:00:00Z', opens: 0,
      }))
      const res = await app.request('/api/cw/git/status/..%2Foutside/s')
      expect(res.status).toBe(404)
    })

    it('refuses to start a task whose name climbs out of the sessions folder', async () => {
      const res = await app.request('/api/cw/start', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'task', project: '..', task: 'x', description: 'd' }),
      })
      expect(res.status).toBe(400)
      expect(existsSync(join(TEST_CW, 'task-x'))).toBe(false)
    })
  })

  describe('POST /api/cw/done', () => {
    const cwScript = () => join(TEST_CW, 'bin/cw')
    const argsLog = () => join(TEST_CW, 'done-args.log')
    const writeCw = (body: string) => {
      writeFileSync(cwScript(), `#!/bin/sh\n${body}\n`)
      chmodSync(cwScript(), 0o755)
    }
    const done = (body: Record<string, string>) => app.request('/api/cw/done', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    })

    afterAll(() => writeCw('exit 0'))

    it('runs cw loop --done and waits for it', async () => {
      writeCw(`echo "$@" > "${argsLog()}"\nexit 0`)
      const res = await done({ project: 'testproj', task: 'donetest', type: 'loop' })
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ ok: true })
      expect(readFileSync(argsLog(), 'utf-8').trim()).toBe('loop testproj donetest --done')
    })

    it('emits task.done with the session fields after a good close', async () => {
      writeCw('exit 0')
      const emitted: Array<[string, unknown]> = []
      const eventsApp = new Hono()
      eventsApp.route('/api/cw', cwRoutes(new CWReader(TEST_CW), { events: { emit: (name, payload) => emitted.push([name, payload]) } }))
      await eventsApp.request('/api/cw/done', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ project: 'testproj', task: 'mytask', type: 'task' }) })
      expect(emitted).toEqual([['task.done', expect.objectContaining({ project: 'testproj', sessionDir: 'task-mytask', type: 'task', command: 'work' })]])
    })

    it('emits nothing when cw fails to close', async () => {
      writeCw('exit 3')
      const emitted: unknown[] = []
      const eventsApp = new Hono()
      eventsApp.route('/api/cw', cwRoutes(new CWReader(TEST_CW), { events: { emit: (...args) => emitted.push(args) } }))
      await eventsApp.request('/api/cw/done', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ project: 'testproj', task: 'mytask', type: 'task' }) })
      expect(emitted).toEqual([])
    })

    it('runs cw work --done for a task', async () => {
      writeCw(`echo "$@" > "${argsLog()}"\nexit 0`)
      await done({ project: 'testproj', task: 'mytask', type: 'task' })
      expect(readFileSync(argsLog(), 'utf-8').trim()).toBe('work testproj mytask --done')
    })

    it('returns the tail of cw output without ANSI codes when it fails', async () => {
      writeCw(`echo "Closing task: mytask"\nprintf '\\033[31mError:\\033[0m worktree is locked\\n' >&2\nexit 3`)
      const res = await done({ project: 'testproj', task: 'mytask', type: 'task' })
      expect(res.status).toBe(500)
      const body = await res.json() as { ok: boolean; error: string }
      expect(body.ok).toBe(false)
      expect(body.error).toBe('Closing task: mytask\nError: worktree is locked')
    })

    it('closes stdin so a prompt from cw cannot wait for the timeout', async () => {
      const quickApp = new Hono()
      quickApp.route('/api/cw', cwRoutes(new CWReader(TEST_CW), { cwDoneTimeoutMs: 3000 }))
      writeCw(`read answer || exit 0\nexit 5`)
      const res = await quickApp.request('/api/cw/done', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ project: 'testproj', task: 'mytask', type: 'task' }),
      })
      expect(await res.json()).toEqual({ ok: true })
    })

    it('says cw --done timed out when it is killed by the timeout', async () => {
      const slowApp = new Hono()
      slowApp.route('/api/cw', cwRoutes(new CWReader(TEST_CW), { cwDoneTimeoutMs: 300 }))
      writeCw(`echo "Closing task: mytask"\nexec sleep 5`)
      const res = await slowApp.request('/api/cw/done', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ project: 'testproj', task: 'mytask', type: 'task' }),
      })
      expect(res.status).toBe(500)
      const body = await res.json() as { ok: boolean; error: string }
      expect(body.error.split('\n')[0]).toBe('cw --done timed out after 300 ms')
      expect(body.error).toContain('Closing task: mytask')
    })

    it('words the default timeout in seconds', () => {
      expect(cwDoneTimeoutMessage(60_000)).toBe('cw --done timed out after 60 s')
    })
  })

  describe('tailOutput', () => {
    it('keeps the last lines and strips ANSI codes', () => {
      const text = Array.from({ length: 25 }, (_, i) => `\x1b[2mline ${i + 1}\x1b[0m`).join('\n')
      const tail = tailOutput(text).split('\n')
      expect(tail).toHaveLength(20)
      expect(tail[0]).toBe('line 6')
      expect(tail[19]).toBe('line 25')
    })
  })

  describe('git routes on a real worktree', () => {
    let repo: FixtureRepo

    beforeAll(() => {
      repo = makeFixtureRepo()
      repo.git('switch', '-q', '-c', 'fix-diff')
      writeFileSync(join(repo.work, 'a.txt'), 'one\n')
      repo.git('add', 'a.txt')
      repo.git('commit', '-q', '-m', 'a')
      mkdirSync(join(TEST_CW, 'sessions/testproj/task-fix-diff'), { recursive: true })
      writeFileSync(join(TEST_CW, 'sessions/testproj/task-fix-diff/session.json'), JSON.stringify({
        project: 'testproj', task: 'fix-diff', type: 'task', account: 'default', worktree: repo.work,
        base_branch: 'origin/main', notes: '', status: 'active',
        created: '2026-09-14T00:00:00Z', last_opened: '2026-09-14T00:00:00Z', opens: 1,
      }))
    })

    afterAll(() => { rmSync(repo.root, { recursive: true, force: true }) })

    it('reads the branch', async () => {
      const res = await app.request('/api/cw/git/branch/testproj/task-fix-diff')
      expect(await res.json()).toEqual({ branch: 'fix-diff' })
    })

    it('diffs against the base branch instead of HEAD~5', async () => {
      const res = await app.request('/api/cw/git/diff/testproj/task-fix-diff')
      const body = await res.json() as { output: string }
      expect(body.output).toContain('a.txt')
      expect(body.output).toContain('1 file changed')
    })

    it('reads a clean status as empty output', async () => {
      const res = await app.request('/api/cw/git/status/testproj/task-fix-diff')
      expect(await res.json()).toEqual({ output: '' })
    })
  })

  describe('GET /api/cw/browse-dirs', () => {
    const sandbox = join(tmpdir(), `forge-browse-${Date.now()}`)
    const childA = join(sandbox, 'alpha')
    const childB = join(sandbox, 'beta')
    const hidden = join(sandbox, '.hidden')

    beforeAll(() => {
      mkdirSync(childA, { recursive: true })
      mkdirSync(childB, { recursive: true })
      mkdirSync(hidden, { recursive: true })
      mkdirSync(join(childA, '.git'), { recursive: true })
    })

    afterAll(() => {
      rmSync(sandbox, { recursive: true, force: true })
    })

    it('lists subdirectories of an absolute path', async () => {
      const res = await app.request(`/api/cw/browse-dirs?path=${encodeURIComponent(sandbox)}`)
      expect(res.status).toBe(200)
      const body = await res.json() as {
        ok: boolean; path: string; parent: string | null; isGitRepo: boolean
        entries: { name: string; isGitRepo: boolean }[]
      }
      expect(body.ok).toBe(true)
      expect(body.path).toBe(sandbox)
      expect(body.parent).toBe(join(sandbox, '..').replace(/\/$/, ''))
      expect(body.isGitRepo).toBe(false)
      const names = body.entries.map(e => e.name)
      expect(names).toContain('alpha')
      expect(names).toContain('beta')
      // hidden entries are filtered out
      expect(names).not.toContain('.hidden')
      const alpha = body.entries.find(e => e.name === 'alpha')!
      expect(alpha.isGitRepo).toBe(true)
    })

    it('reports isGitRepo on the current path when .git exists', async () => {
      const res = await app.request(`/api/cw/browse-dirs?path=${encodeURIComponent(childA)}`)
      expect(res.status).toBe(200)
      const body = await res.json() as { ok: boolean; isGitRepo: boolean }
      expect(body.ok).toBe(true)
      expect(body.isGitRepo).toBe(true)
    })

    it('returns 404 for a path that does not exist', async () => {
      const res = await app.request(`/api/cw/browse-dirs?path=${encodeURIComponent('/definitely/not/here-xyz')}`)
      expect(res.status).toBe(404)
      const body = await res.json() as { ok: boolean }
      expect(body.ok).toBe(false)
    })

    it('rejects relative paths', async () => {
      const res = await app.request(`/api/cw/browse-dirs?path=${encodeURIComponent('relative/path')}`)
      expect(res.status).toBe(400)
      const body = await res.json() as { ok: boolean; error: string }
      expect(body.ok).toBe(false)
    })
  })

  describe('POST /api/cw/register-project', () => {
    const sandbox = join(tmpdir(), `forge-register-${Date.now()}`)
    const gitRepo = join(sandbox, 'somerepo')
    const notRepo = join(sandbox, 'plain-folder')

    beforeAll(() => {
      mkdirSync(join(gitRepo, '.git'), { recursive: true })
      mkdirSync(notRepo, { recursive: true })
    })

    afterAll(() => {
      rmSync(sandbox, { recursive: true, force: true })
    })

    it('rejects missing path or account', async () => {
      const res = await app.request('/api/cw/register-project', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: gitRepo })
      })
      expect(res.status).toBe(400)
      const body = await res.json() as { ok: boolean; error: string }
      expect(body.ok).toBe(false)
      expect(body.error).toContain('required')
    })

    it('rejects invalid account name', async () => {
      const res = await app.request('/api/cw/register-project', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: gitRepo, account: 'bad name!' })
      })
      expect(res.status).toBe(400)
    })

    it('returns 404 when path does not exist', async () => {
      const res = await app.request('/api/cw/register-project', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: '/definitely/not/here-abc', account: 'default' })
      })
      expect(res.status).toBe(404)
    })

    it('rejects path that is not a git repository', async () => {
      const res = await app.request('/api/cw/register-project', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: notRepo, account: 'default' })
      })
      expect(res.status).toBe(400)
      const body = await res.json() as { ok: boolean; error: string }
      expect(body.ok).toBe(false)
      expect(body.error).toContain('git repository')
    })

    it('returns 404 for unknown account', async () => {
      const res = await app.request('/api/cw/register-project', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: gitRepo, account: 'nosuchaccount' })
      })
      expect(res.status).toBe(404)
      const body = await res.json() as { ok: boolean; error: string }
      expect(body.ok).toBe(false)
      expect(body.error).toContain('does not exist')
    })

    it('returns 409 when project name (folder basename) is already registered', async () => {
      // testproj is registered in beforeAll above
      const existingRepo = join(sandbox, 'testproj')
      mkdirSync(join(existingRepo, '.git'), { recursive: true })
      const res = await app.request('/api/cw/register-project', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: existingRepo, account: 'default' })
      })
      expect(res.status).toBe(409)
      const body = await res.json() as { ok: boolean; error: string }
      expect(body.ok).toBe(false)
      expect(body.error).toContain('already registered')
    })
  })

  const start = (body: Record<string, unknown>) => app.request('/api/cw/start', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })

  it('POST /api/cw/start stores the harness on a task and in the command', async () => {
    const res = await start({ type: 'dev', project: 'testproj', task: 'harness-task', account: 'default', harness: 'codex' })
    const body = await res.json() as { ok: boolean; session: { harness?: string }; command: string }
    expect(body.ok).toBe(true)
    expect(body.session.harness).toBe('codex')
    expect(body.command).toContain('--harness codex')
  })

  it('POST /api/cw/start stores the harness on a general session', async () => {
    const res = await start({ type: 'general', account: 'default', harness: 'codex' })
    const body = await res.json() as { session: { harness?: string } }
    expect(body.session.harness).toBe('codex')
  })

  it('POST /api/cw/start runs a general session in a directory under a name', async () => {
    const res = await start({ type: 'general', account: 'default', directory: '/tmp/frames/checkout', task: 'Liveframe: checkout' })
    const body = await res.json() as { session: { worktree: string; task?: string; project: string } }
    expect(body.session.worktree).toBe('/tmp/frames/checkout')
    expect(body.session.task).toBe('Liveframe: checkout')
    expect(body.session.project).toBe('__general')
  })

  it('POST /api/cw/start rejects an invalid harness', async () => {
    const res = await start({ type: 'dev', project: 'testproj', task: 'bad-harness', harness: 'Codex!' })
    expect(res.status).toBe(400)
    expect((await res.json() as { error: string }).error).toBe('Invalid harness')
  })

  it('POST /api/cw/start rejects a loop on a harness other than claude', async () => {
    const res = await start({ type: 'loop', project: 'testproj', loopPrompt: 'run tests', name: 'harness-loop', harness: 'codex' })
    expect(res.status).toBe(400)
    expect((await res.json() as { error: string }).error).toBe('Loop runs on Claude Code only')
  })

  it('POST /api/cw/start accepts a loop on claude', async () => {
    const res = await start({ type: 'loop', project: 'testproj', loopPrompt: 'run tests', name: 'harness-loop', harness: 'claude' })
    const body = await res.json() as { ok: boolean; session: { harness?: string } }
    expect(body.ok).toBe(true)
    expect(body.session.harness).toBe('claude')
  })

  it('POST /api/cw/start type=login returns an account login session', async () => {
    const res = await start({ type: 'login', account: 'default', harness: 'opencode' })
    const body = await res.json() as { ok: boolean; session: Record<string, unknown> }
    expect(body.ok).toBe(true)
    expect(body.session).toMatchObject({
      project: '__accounts', type: 'login', account: 'default', harness: 'opencode', sessionDir: 'login-default-opencode',
    })
  })

  it('POST /api/cw/start type=login rejects an unknown account', async () => {
    const res = await start({ type: 'login', account: 'nobody', harness: 'codex' })
    expect(res.status).toBe(400)
  })

  it('POST /api/cw/start type=login requires a harness', async () => {
    const res = await start({ type: 'login', account: 'default' })
    expect(res.status).toBe(400)
  })

  describe('GET /api/cw/review-state', () => {
    const notRepo = join(tmpdir(), `forge-review-route-${Date.now()}`)
    let calls = 0
    let reviewApp: Hono

    beforeAll(() => {
      mkdirSync(notRepo, { recursive: true })
      mkdirSync(join(TEST_CW, 'sessions/testproj/task-reviewed'), { recursive: true })
      writeFileSync(join(TEST_CW, 'sessions/testproj/task-reviewed/session.json'), JSON.stringify({
        project: 'testproj', task: 'reviewed', type: 'task', account: 'default', worktree: notRepo, notes: '',
        status: 'active', created: '2026-09-14T00:00:00Z', last_opened: '2026-09-14T00:00:00Z', opens: 1,
      }))
      const runner: Runner = async () => { calls++; return { code: 128, stdout: '', stderr: 'not a git repository' } }
      reviewApp = new Hono()
      reviewApp.route('/api/cw', cwRoutes(new CWReader(TEST_CW), { runner }))
    })

    afterAll(() => { rmSync(notRepo, { recursive: true, force: true }) })

    it('returns 404 for an unknown session', async () => {
      const res = await reviewApp.request('/api/cw/review-state/testproj/task-nope')
      expect(res.status).toBe(404)
    })

    it('returns workspace none for a loop session', async () => {
      const res = await reviewApp.request('/api/cw/review-state/testproj/loop-noworktree')
      expect(res.status).toBe(200)
      expect((await res.json() as TaskReviewState).workspace).toBe('none')
    })

    it('caches a session for 30 s and refreshes with fresh=1', async () => {
      const first = await reviewApp.request('/api/cw/review-state/testproj/task-reviewed')
      expect((await first.json() as TaskReviewState).closeWarnings).toEqual(['state-unknown'])
      const afterFirst = calls
      expect(afterFirst).toBeGreaterThan(0)

      await reviewApp.request('/api/cw/review-state/testproj/task-reviewed')
      expect(calls).toBe(afterFirst)

      await reviewApp.request('/api/cw/review-state/testproj/task-reviewed?fresh=1')
      expect(calls).toBeGreaterThan(afterFirst)
    })
  })

  const pullRequestApp = (runner: Runner, localOnly: boolean) => {
    const reader = new CWReader(TEST_CW)
    reader.getProjects = () => ({ testproj: { path: tmpdir() } }) as unknown as ReturnType<CWReader['getProjects']>
    const target = new Hono()
    target.route('/api/cw', cwRoutes(reader, { runner, localOnly }))
    return target
  }
  const postTo = (target: Hono, at: string, body: unknown) => target.request(at, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const writeReviewSession = (pr: string) => {
    mkdirSync(join(TEST_CW, `sessions/testproj/review-pr-${pr}`), { recursive: true })
    writeFileSync(join(TEST_CW, `sessions/testproj/review-pr-${pr}/session.json`), JSON.stringify({
      project: 'testproj', pr, type: 'review', account: 'default', notes: '',
      status: 'active', created: '2026-09-14T00:00:00Z', last_opened: '2026-09-14T00:00:00Z', opens: 1,
    }))
  }

  describe('/api/cw/pull-requests/…/merge', () => {
    const url = '/api/cw/pull-requests/testproj/review-pr-41/41/merge'
    const head = 'a'.repeat(40)
    const raw = {
      number: 41, title: 'Fix', author: { login: 'ana' }, state: 'OPEN', url: 'https://github.com/o/r/pull/41', isDraft: false, baseRefName: 'dev',
      headRefOid: head, reviewDecision: 'APPROVED', statusCheckRollup: [], mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN',
    }
    let merged = false
    const runner: Runner = async (bin, args) => {
      if (bin === 'git') return { code: 0, stdout: 'https://github.com/o/r.git\n', stderr: '' }
      if (args[0] === 'repo') return { code: 0, stdout: JSON.stringify({ mergeCommitAllowed: true, viewerDefaultMergeMethod: 'MERGE' }), stderr: '' }
      if (args[1] === 'merge') { merged = true; return { code: 0, stdout: '', stderr: '' } }
      return { code: 0, stdout: JSON.stringify(merged ? { ...raw, state: 'MERGED' } : raw), stderr: '' }
    }
    const appWith = (localOnly: boolean) => pullRequestApp(runner, localOnly)
    const post = (target: Hono, body: unknown, at = url) => postTo(target, at, body)

    beforeAll(() => {
      writeReviewSession('41')
    })

    it('is for the machine running Orky, a pull request of the session and a known method', async () => {
      expect((await post(appWith(false), { method: 'merge', head })).status).toBe(403)
      expect((await post(appWith(true), { method: 'admin', head })).status).toBe(400)
      expect((await post(appWith(true), { method: 'merge', head }, url.replace('/41/', '/42/'))).status).toBe(409)
      expect((await post(appWith(true), { method: 'merge', head }, url.replace('review-pr-41', 'task-nope'))).status).toBe(404)
      expect(merged).toBe(false)
    })

    it('says how it can be merged, then merges it', async () => {
      const target = appWith(true)
      expect(await (await target.request(url)).json()).toEqual({ methods: ['merge'] })
      const res = await post(target, { method: 'merge', head })
      expect([res.status, await res.json()]).toEqual([200, { merged: true }])
    })
  })

  describe('/api/cw/pull-requests/…/approve', () => {
    const url = '/api/cw/pull-requests/testproj/review-pr-52/52/approve'
    const head = 'a'.repeat(40)
    const raw = {
      number: 52, title: 'Fix', author: { login: 'ana' }, state: 'OPEN', url: 'https://github.com/o/r/pull/52', isDraft: false, baseRefName: 'dev',
      headRefOid: head, reviewDecision: '', statusCheckRollup: [], mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN',
    }
    let reviews: unknown[] = []
    const writes: string[][] = []
    const runner: Runner = async (bin, args) => {
      if (bin === 'git') return { code: 0, stdout: 'https://github.com/o/r.git\n', stderr: '' }
      if (args[1] === 'graphql') return { code: 0, stdout: JSON.stringify({ data: { repository: { pullRequest: { viewerDidAuthor: false, latestOpinionatedReviews: { nodes: reviews } } } } }), stderr: '' }
      if (args[0] === 'pr' && args[1] === 'view') return { code: 0, stdout: JSON.stringify(raw), stderr: '' }
      writes.push(args)
      reviews = [{ viewerDidAuthor: true, state: 'APPROVED', commit: { oid: head } }]
      return { code: 0, stdout: '{}', stderr: '' }
    }
    const appWith = (localOnly: boolean) => pullRequestApp(runner, localOnly)
    const post = (target: Hono, body: unknown, at = url) => postTo(target, at, body)
    const viewer = async (target: Hono) => {
      const state = await (await target.request('/api/cw/review-state/testproj/review-pr-52?fresh=1')).json() as TaskReviewState
      return state.prs[0].viewer
    }

    beforeAll(() => {
      writeReviewSession('52')
    })

    it('is for the machine running Orky and a pull request of the session', async () => {
      expect((await post(appWith(false), { head })).status).toBe(403)
      expect((await post(appWith(true), {})).status).toBe(400)
      expect((await post(appWith(true), { head }, url.replace('/52/', '/53/'))).status).toBe(409)
      expect((await post(appWith(true), { head }, url.replace('review-pr-52', 'task-nope'))).status).toBe(404)
      expect(writes).toEqual([])
    })

    it('approves once, and the review state then says so', async () => {
      const target = appWith(true)
      expect(await viewer(target)).toEqual({ author: false, approval: null })
      const res = await post(target, { head })
      expect([res.status, await res.json()]).toEqual([200, { approved: true }])
      expect(writes).toHaveLength(1)
      expect(await viewer(target)).toEqual({ author: false, approval: 'latest' })
    })

    it('tells an approval of an earlier commit from the latest, and ignores other approvers', async () => {
      reviews = [{ viewerDidAuthor: true, state: 'APPROVED', commit: { oid: 'b'.repeat(40) } }, { viewerDidAuthor: false, state: 'APPROVED', commit: { oid: head } }]
      expect(await viewer(appWith(true))).toEqual({ author: false, approval: 'earlier' })
    })
  })

  describe('/api/cw/auto-approve', () => {
    it('switches one pull request review on and off, and nothing else', async () => {
      const calls: Array<[string, boolean]> = []
      const autoApprove = { views: () => ({}), set: (key: string, on: boolean) => { calls.push([key, on]); return { on } } } as unknown as AutoApprove
      writeReviewSession('61')
      const target = new Hono()
      target.route('/api/cw', cwRoutes(new CWReader(TEST_CW), { autoApprove }))
      const put = async (dir: string, body: unknown) => (await target.request(`/api/cw/auto-approve/testproj/${dir}`, { method: 'PUT', body: JSON.stringify(body) })).status
      expect(await put('review-pr-61', { on: 'yes' })).toBe(400)
      expect(await put('task-reviewed', { on: true })).toBe(400)
      expect(await put('review-pr-999', { on: true })).toBe(404)
      expect(calls).toEqual([])
      expect(await put('review-pr-61', { on: true })).toBe(200)
      expect(calls).toEqual([['testproj::review-pr-61', true]])
      expect(await (await target.request('/api/cw/auto-approve')).json()).toEqual({ reviews: {} })
    })
  })

  describe('editors', () => {
    const workspace = join(tmpdir(), `forge-editor-route-${Date.now()}`)
    const editors: DetectedEditor[] = [{ id: 'vscode', label: 'VS Code', bin: '/bin/sh', args: ['-c', 'exit 0'] }]
    let localApp: Hono
    let remoteApp: Hono

    beforeAll(() => {
      mkdirSync(workspace, { recursive: true })
      mkdirSync(join(TEST_CW, 'sessions/testproj/task-editable'), { recursive: true })
      writeFileSync(join(TEST_CW, 'sessions/testproj/task-editable/session.json'), JSON.stringify({
        project: 'testproj', task: 'editable', type: 'task', account: 'default', worktree: workspace, notes: '',
        status: 'active', created: '2026-09-14T00:00:00Z', last_opened: '2026-09-14T00:00:00Z', opens: 1,
      }))
      localApp = new Hono()
      localApp.route('/api/cw', cwRoutes(new CWReader(TEST_CW), { editors, localOnly: true }))
      remoteApp = new Hono()
      remoteApp.route('/api/cw', cwRoutes(new CWReader(TEST_CW), { editors, localOnly: false }))
    })

    afterAll(() => { rmSync(workspace, { recursive: true, force: true }) })

    const open = (target: Hono, body: Record<string, string>) => target.request('/api/cw/open-in-editor', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    })

    it('lists detected editors in local mode and none remotely', async () => {
      expect(await (await localApp.request('/api/cw/editors')).json()).toEqual({ enabled: true, editors: [{ id: 'vscode', label: 'VS Code' }] })
      expect(await (await remoteApp.request('/api/cw/editors')).json()).toEqual({ enabled: false, editors: [] })
    })

    it('refuses to open an editor remotely', async () => {
      const res = await open(remoteApp, { project: 'testproj', sessionDir: 'task-editable', editor: 'vscode' })
      expect(res.status).toBe(403)
    })

    it('rejects an editor that was not detected', async () => {
      const res = await open(localApp, { project: 'testproj', sessionDir: 'task-editable', editor: 'zed' })
      expect(res.status).toBe(400)
    })

    it('returns 404 when the task has no workspace on disk', async () => {
      const res = await open(localApp, { project: 'testproj', sessionDir: 'task-mytask', editor: 'vscode' })
      expect(res.status).toBe(404)
    })

    it('opens the worktree', async () => {
      const res = await open(localApp, { project: 'testproj', sessionDir: 'task-editable', editor: 'vscode' })
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ ok: true })
    })
  })
})

describe('GET /api/cw/harnesses', () => {
  const DIR = join(import.meta.dirname, '../.test-cw-harnesses')
  const FIXTURE = join(import.meta.dirname, '__fixtures__/cw-0.3.0/doctor-two-accounts.json')
  let app: Hono
  let previousLinear: string | undefined

  beforeAll(() => {
    previousLinear = process.env.LINEAR_API_KEY
    delete process.env.LINEAR_API_KEY
    mkdirSync(join(DIR, 'bin'), { recursive: true })
    writeFileSync(join(DIR, 'bin/cw'), `#!/bin/sh\ncat '${FIXTURE}'\n`)
    chmodSync(join(DIR, 'bin/cw'), 0o755)
    writeFileSync(join(DIR, 'tokens.env'), 'NOTION_TOKEN=secret-notion\n')
    app = new Hono()
    app.route('/api/cw', cwRoutes(new CWReader(DIR)))
  })

  afterAll(() => {
    if (previousLinear !== undefined) process.env.LINEAR_API_KEY = previousLinear
    rmSync(DIR, { recursive: true, force: true })
  })

  it('returns doctor, capabilities per harness and token presence only', async () => {
    const res = await app.request('/api/cw/harnesses')
    const text = await res.text()
    const body = JSON.parse(text) as { available: boolean; capabilities: Record<string, string[]>; contextTokens: unknown; doctor: { accounts: unknown[] } }
    expect(body.available).toBe(true)
    expect(body.doctor.accounts).toHaveLength(2)
    expect(body.capabilities.codex).toContain('headless_login')
    expect(body.capabilities.pi).toEqual(['model_flag'])
    expect(body.contextTokens).toEqual({ linear: false, notion: true })
    expect(text).not.toContain('secret-notion')
  })

  it('emits harness.changed when a cell changes between readings', async () => {
    const live = join(DIR, 'doctor-live.json')
    const doctor = JSON.parse(readFileSync(FIXTURE, 'utf-8')) as { accounts: Array<{ name: string; harnesses: Array<{ harness: string; status: string }> }> }
    writeFileSync(live, JSON.stringify(doctor))
    writeFileSync(join(DIR, 'bin/cw'), `#!/bin/sh\ncat '${live}'\n`)
    const emitted: Array<[string, unknown]> = []
    const eventsApp = new Hono()
    eventsApp.route('/api/cw', cwRoutes(new CWReader(DIR), { events: { emit: (name, payload) => emitted.push([name, payload]) } }))
    await eventsApp.request('/api/cw/harnesses?fresh=1')
    expect(emitted).toEqual([])
    const cell = doctor.accounts[0].harnesses[0]
    const from = cell.status
    cell.status = from === 'logged_in' ? 'logged_out' : 'logged_in'
    writeFileSync(live, JSON.stringify(doctor))
    await eventsApp.request('/api/cw/harnesses?fresh=1')
    expect(emitted).toEqual([['harness.changed', { account: doctor.accounts[0].name, harness: cell.harness, from, to: cell.status }]])
    writeFileSync(join(DIR, 'bin/cw'), `#!/bin/sh\ncat '${FIXTURE}'\n`)
  })
})

describe('POST /api/cw/accounts with a harness', () => {
  const DIR = join(import.meta.dirname, '../.test-cw-accounts')
  const ARGS = join(DIR, 'args.txt')
  let app: Hono

  const add = (body: Record<string, unknown>) => app.request('/api/cw/accounts', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  const recordedArgs = () => readFileSync(ARGS, 'utf-8').trim().split('\n')

  beforeAll(() => {
    mkdirSync(join(DIR, 'bin'), { recursive: true })
    mkdirSync(join(DIR, 'accounts'), { recursive: true })
    writeFileSync(join(DIR, 'bin/cw'), [
      '#!/bin/sh',
      '[ -n "$CW_HARNESS" ] && exit 3',
      'if [ "$3" = "fail" ]; then echo "Account \'fail\' already exists" >&2; echo "second line" >&2; exit 1; fi',
      `printf '%s\\n' "$@" > '${ARGS}'`,
      '',
    ].join('\n'))
    chmodSync(join(DIR, 'bin/cw'), 0o755)
    app = new Hono()
    app.route('/api/cw', cwRoutes(new CWReader(DIR)))
  })

  afterAll(() => rmSync(DIR, { recursive: true, force: true }))

  it('passes harness, provider and model to cw account add', async () => {
    const res = await add({ name: 'glm', harness: 'opencode', provider: 'zai', model: 'glm-5.1' })
    expect(res.status).toBe(200)
    expect(recordedArgs()).toEqual(['account', 'add', 'glm', '--harness', 'opencode', '--provider', 'zai', '--model', 'glm-5.1'])
  })

  it('keeps today\'s arguments for a name alone', async () => {
    await add({ name: 'plain' })
    expect(recordedArgs()).toEqual(['account', 'add', 'plain'])
  })

  it('treats empty optional fields as absent', async () => {
    await add({ name: 'empty-fields', harness: '', provider: '', model: '' })
    expect(recordedArgs()).toEqual(['account', 'add', 'empty-fields'])
  })

  it('rejects a provider on a harness without custom providers', async () => {
    const res = await add({ name: 'nope', provider: 'zai' })
    expect(res.status).toBe(400)
    expect((await res.json() as { error: string }).error).toBe('claude cannot use a provider')
  })

  it('rejects an invalid harness', async () => {
    const res = await add({ name: 'nope', harness: 'Open Code' })
    expect(res.status).toBe(400)
    expect((await res.json() as { error: string }).error).toBe('Invalid harness')
  })

  it('rejects an invalid model', async () => {
    const res = await add({ name: 'nope', harness: 'codex', model: 'bad model' })
    expect(res.status).toBe(400)
    expect((await res.json() as { error: string }).error).toBe('Invalid model')
  })

  it('reports the first line cw printed on failure', async () => {
    const res = await add({ name: 'fail' })
    expect(res.status).toBe(500)
    const { error } = await res.json() as { error: string }
    expect(error).toBe("Failed to create account: Account 'fail' already exists")
  })

  it('never passes CW_HARNESS to cw', async () => {
    const previous = process.env.CW_HARNESS
    process.env.CW_HARNESS = 'pi'
    try {
      expect((await add({ name: 'no-env' })).status).toBe(200)
    } finally {
      if (previous === undefined) delete process.env.CW_HARNESS
      else process.env.CW_HARNESS = previous
    }
  })

  it('never passes CW_HARNESS to cw when registering a project', async () => {
    const repoDir = join(DIR, 'repo')
    mkdirSync(join(repoDir, '.git'), { recursive: true })
    mkdirSync(join(DIR, 'accounts/reg-acct'), { recursive: true })

    const previous = process.env.CW_HARNESS
    process.env.CW_HARNESS = 'pi'
    try {
      const res = await app.request('/api/cw/register-project', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: repoDir, account: 'reg-acct' }),
      })
      expect(res.status).toBe(200)
      expect(recordedArgs()).toEqual(['project', 'register', repoDir, '--account', 'reg-acct'])
    } finally {
      if (previous === undefined) delete process.env.CW_HARNESS
      else process.env.CW_HARNESS = previous
    }
  })
})

describe('account login routes', () => {
  const DIR = join(import.meta.dirname, '../.test-cw-logins')
  let app: Hono
  let logins: LoginManager

  const post = (path: string, body: Record<string, unknown>) => app.request(path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })

  beforeAll(() => {
    mkdirSync(join(DIR, 'bin'), { recursive: true })
    mkdirSync(join(DIR, 'accounts/work'), { recursive: true })
    writeFileSync(join(DIR, 'bin/cw'), [
      '#!/bin/sh',
      '[ -n "$CW_HARNESS" ] && exit 3',
      'case "$*" in',
      "  *--no-browser*) printf 'CW_LOGIN_URL=https://auth.openai.com/codex/device\\nCW_LOGIN_CODE=WXYZ-4821\\n'; sleep 30 ;;",
      '  *--with-api-key*)',
      '    read key',
      `    printf '%s\\n' "$@" > '${join(DIR, 'args.txt')}'`,
      `    printf '%s' "$key" > '${join(DIR, 'stdin.txt')}'`,
      '    if [ "$key" = "sk-badkey" ]; then echo "rejected key $key" >&2; exit 1; fi',
      '    exit 0 ;;',
      'esac',
      '',
    ].join('\n'))
    chmodSync(join(DIR, 'bin/cw'), 0o755)
    logins = new LoginManager(join(DIR, 'bin/cw'))
    app = new Hono()
    app.route('/api/cw', cwRoutes(new CWReader(DIR), { loginManager: logins }))
  })

  afterAll(() => {
    logins.dispose()
    rmSync(DIR, { recursive: true, force: true })
  })

  it('starts a codex device login and exposes its URL and code', async () => {
    const res = await post('/api/cw/accounts/work/login', { harness: 'codex' })
    expect((await res.json() as { login: { status: string } }).login.status).toBe('running')

    await vi.waitFor(async () => {
      const state = await (await app.request('/api/cw/accounts/work/login/codex')).json() as { login: { url: string | null; code: string | null } }
      expect(state.login).toMatchObject({ url: 'https://auth.openai.com/codex/device', code: 'WXYZ-4821' })
    }, { timeout: 5000 })

    const stopped = await app.request('/api/cw/accounts/work/login/codex', { method: 'DELETE' })
    expect(stopped.status).toBe(200)
    const after = await (await app.request('/api/cw/accounts/work/login/codex')).json() as { login: { status: string } }
    expect(after.login.status).toBe('exited')
  })

  it('refuses a device login on a harness without one', async () => {
    const res = await post('/api/cw/accounts/work/login', { harness: 'claude' })
    expect(res.status).toBe(400)
  })

  it('returns 404 for an unknown account', async () => {
    const res = await post('/api/cw/accounts/nobody/login', { harness: 'codex' })
    expect(res.status).toBe(404)
  })

  it('returns 404 when no login is in progress', async () => {
    const res = await app.request('/api/cw/accounts/work/login/opencode')
    expect(res.status).toBe(404)
  })

  it('sends the API key on stdin only', async () => {
    const res = await post('/api/cw/accounts/work/api-key', { harness: 'codex', apiKey: 'sk-goodkey' })
    expect(res.status).toBe(200)
    expect(readFileSync(join(DIR, 'stdin.txt'), 'utf-8')).toBe('sk-goodkey')
    const args = readFileSync(join(DIR, 'args.txt'), 'utf-8').trim().split('\n')
    expect(args).toEqual(['account', 'login', 'work', '--harness', 'codex', '--with-api-key', '-'])
  })

  it('redacts the key when cw rejects it', async () => {
    const res = await post('/api/cw/accounts/work/api-key', { harness: 'codex', apiKey: 'sk-badkey' })
    expect(res.status).toBe(500)
    const text = await res.text()
    expect(text).toContain('rejected key ***')
    expect(text).not.toContain('sk-badkey')
  })

  it('refuses an API key on a harness without an API key login', async () => {
    const res = await post('/api/cw/accounts/work/api-key', { harness: 'opencode', apiKey: 'sk-goodkey' })
    expect(res.status).toBe(400)
  })

  it('refuses a key with a newline', async () => {
    const res = await post('/api/cw/accounts/work/api-key', { harness: 'codex', apiKey: 'sk-a\nsk-b' })
    expect(res.status).toBe(400)
  })

  it('refuses a key shorter than 8 characters', async () => {
    const res = await post('/api/cw/accounts/work/api-key', { harness: 'codex', apiKey: 'sk-1234' })
    expect(res.status).toBe(400)
    expect((await res.json() as { error: string }).error).toBe('Invalid API key')
  })

  it('never passes CW_HARNESS to cw when importing an API key', async () => {
    const previous = process.env.CW_HARNESS
    process.env.CW_HARNESS = 'pi'
    try {
      const res = await post('/api/cw/accounts/work/api-key', { harness: 'codex', apiKey: 'sk-goodkey' })
      expect(res.status).toBe(200)
    } finally {
      if (previous === undefined) delete process.env.CW_HARNESS
      else process.env.CW_HARNESS = previous
    }
  })
})

describe('GET /api/cw/usage', () => {
  const DIR = join(import.meta.dirname, '../.test-cw-usage')
  const FIXTURE = join(import.meta.dirname, '__fixtures__/usage/doctor-connected.json')
  let app: Hono

  beforeAll(() => {
    mkdirSync(join(DIR, 'bin'), { recursive: true })
    writeFileSync(join(DIR, 'bin/cw'), `#!/bin/sh\ncat '${FIXTURE}'\n`)
    chmodSync(join(DIR, 'bin/cw'), 0o755)
    app = new Hono()
    app.route('/api/cw', cwRoutes(new CWReader(DIR), {
      usage: {
        probes: {
          claude: async () => ({ state: 'ok', windows: [{ label: '5 h', percent: 86, resetsAt: '2026-09-18T00:30:00Z', severity: 'warning', scope: null }], detail: null }),
          codex: async () => ({ state: 'ok', windows: [{ label: '30 d', percent: 20, resetsAt: null, severity: 'normal', scope: null }], detail: null }),
        },
      },
    }))
  })

  afterAll(() => rmSync(DIR, { recursive: true, force: true }))

  it('returns the windows per account and harness', async () => {
    const res = await app.request('/api/cw/usage')
    const body = await res.json() as { available: boolean; usage: Array<{ account: string; harness: string; state: string; windows: unknown[] }> }
    expect(body.available).toBe(true)
    const claude = body.usage.find(u => u.harness === 'claude' && u.state === 'ok')
    expect(claude?.windows[0]).toEqual({ label: '5 h', percent: 86, resetsAt: '2026-09-18T00:30:00Z', severity: 'warning', scope: null })
    expect(body.usage.some(u => u.harness === 'pi')).toBe(false)
  })

  it('never sends a credential to the browser', async () => {
    const text = await (await app.request('/api/cw/usage')).text()
    expect(text).not.toMatch(/sk-ant|accessToken|Bearer/)
  })
})

describe('MCP defaults routes', () => {
  const dir = join(tmpdir(), `forge-mcp-defaults-${process.pid}`)
  const file = join(dir, 'mcp-defaults.json')
  const app = new Hono()
  app.route('/api/cw', cwRoutes(new CWReader(join(dir, 'cw')), { mcpDefaultsFile: file }))
  const put = (body: unknown) => app.request('/api/cw/mcp-defaults', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it('answers null before a list is saved, then the saved list', async () => {
    expect(await (await app.request('/api/cw/mcp-defaults')).json()).toEqual({ names: null })
    expect((await put({ names: ['linear', 'github'] })).status).toBe(200)
    expect(await (await app.request('/api/cw/mcp-defaults')).json()).toEqual({ names: ['linear', 'github'] })
    expect(await (await put({ names: null })).json()).toEqual({ names: null })
  })

  it('refuses anything but names', async () => {
    expect((await put({ names: 'linear' })).status).toBe(400)
    expect((await put({ names: ['a;b'] })).status).toBe(400)
  })
})

describe('GET /api/cw/models', () => {
  const DIR = join(import.meta.dirname, '../.test-cw-models')
  const FIXTURE = join(import.meta.dirname, '__fixtures__/cw-0.3.0/doctor-two-accounts.json')
  let app: Hono

  beforeAll(() => {
    mkdirSync(join(DIR, 'bin'), { recursive: true })
    writeFileSync(join(DIR, 'bin/cw'), `#!/bin/sh\ncat '${FIXTURE}'\n`)
    chmodSync(join(DIR, 'bin/cw'), 0o755)
    app = new Hono()
    app.route('/api/cw', cwRoutes(new CWReader(DIR), {
      models: { callAppServer: async () => ({ data: [{ id: 'gpt-6-luna', displayName: 'GPT-6-Luna', isDefault: true }] }) },
    }))
  })

  afterAll(() => rmSync(DIR, { recursive: true, force: true }))

  it('lists the models of an account on a harness', async () => {
    const res = await app.request('/api/cw/models?account=work&harness=codex')
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ harness: 'codex', source: 'live', models: [{ id: 'gpt-6-luna', label: 'GPT-6-Luna', isDefault: true }] })
  })

  it('refuses a missing or unknown account or harness', async () => {
    expect((await app.request('/api/cw/models?harness=codex')).status).toBe(400)
    expect((await app.request('/api/cw/models?account=nobody&harness=codex')).status).toBe(404)
  })
})

describe('agent profile routes', () => {
  const dir = join(tmpdir(), `forge-agents-${process.pid}`)
  const file = join(dir, 'agent-profiles.json')
  const app = new Hono()
  app.route('/api/cw', cwRoutes(new CWReader(join(dir, 'cw')), { agentsFile: file }))
  const put = (body: unknown) => app.request('/api/cw/agents', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const reviewer = { id: 'codex-reviewer', name: 'Codex reviewer', harness: 'codex' }
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it('answers no profiles, then the saved ones', async () => {
    expect(await (await app.request('/api/cw/agents')).json()).toEqual({ profiles: [], defaults: {} })
    expect((await put({ profiles: [reviewer], defaults: { review: 'codex-reviewer' } })).status).toBe(200)
    expect(await (await app.request('/api/cw/agents')).json()).toEqual({ profiles: [reviewer], defaults: { review: 'codex-reviewer' } })
  })

  it('drops a default it cannot keep and refuses a broken profile', async () => {
    expect(await (await put({ profiles: [reviewer], defaults: { loop: 'codex-reviewer', task: 'ghost' } })).json()).toEqual({ profiles: [reviewer], defaults: {} })
    expect((await put({ profiles: [{ ...reviewer, id: 'Bad Id' }] })).status).toBe(400)
  })
})

describe('base branch routes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'orky-base-branch-'))
  const refs = `origin/HEAD\t300\norigin/develop\t200\norigin/feature/sourcing-plus\t250\norigin/story/x-be-1\t100\n`
  const calls: string[][] = []
  const runner: Runner = async (_bin, args) => {
    calls.push(args)
    if (args[0] === 'for-each-ref') return { code: 0, stdout: refs, stderr: '' }
    if (args[0] === 'symbolic-ref') return { code: 0, stdout: 'origin/main\n', stderr: '' }
    if (args[0] === 'rev-parse') return { code: refs.includes(`${args[3].replace('refs/remotes/', '')}\t`) ? 0 : 1, stdout: '', stderr: '' }
    if (args[0] === 'fetch') return { code: 0, stdout: '', stderr: '' }
    return { code: 1, stdout: '', stderr: '' }
  }
  // a CW home of its own: the suite above removes TEST_CW when it ends
  const cwHome = join(dir, 'cw')
  mkdirSync(join(cwHome, 'sessions'), { recursive: true })
  writeFileSync(join(cwHome, 'projects.json'), JSON.stringify({ testproj: { path: dir, account: 'default', type: 'fullstack', registered: '2026-01-01T00:00:00Z' } }))
  const reader = new CWReader(cwHome)
  const app = new Hono()
  app.route('/api/cw', cwRoutes(reader, { runner, projectSettingsFile: join(dir, 'project-settings.json') }))
  const json = (method: string, path: string, body?: unknown) => app.request(path, { method, headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })

  it('suggests the branches that match what is typed, and the repo default', async () => {
    const res = await json('GET', '/api/cw/branches/testproj?q=sourcing')
    expect(await res.json()).toEqual({ repoDefault: 'main', branches: [{ name: 'feature/sourcing-plus', at: 250_000 }] })
    expect(((await (await json('GET', '/api/cw/branches/testproj')).json()) as { branches: unknown[] }).branches).toEqual([])
    await json('GET', '/api/cw/branches/testproj?q=dev&fetch=1')
    expect(calls.some(c => c[0] === 'fetch')).toBe(true)
    expect((await json('GET', '/api/cw/branches/nope?q=x')).status).toBe(404)
  })

  it("saves a project's base branch only when origin has it", async () => {
    expect(await (await json('GET', '/api/cw/project-settings/testproj')).json()).toEqual({ baseBranch: null, repoDefault: 'main' })
    expect((await json('PUT', '/api/cw/project-settings/testproj', { baseBranch: 'devlop' })).status).toBe(400)
    expect(await (await json('PUT', '/api/cw/project-settings/testproj', { baseBranch: 'origin/develop' })).json()).toEqual({ baseBranch: 'develop', repoDefault: 'main' })
    expect(await (await json('PUT', '/api/cw/project-settings/testproj', { baseBranch: null })).json()).toEqual({ baseBranch: null, repoDefault: 'main' })
  })

  it('starts a task from the saved base, or from the one the start asks for', async () => {
    await json('PUT', '/api/cw/project-settings/testproj', { baseBranch: 'develop' })
    const saved = await (await json('POST', '/api/cw/start', { type: 'work', project: 'testproj', task: 'base-a' })).json() as { session: { startBase?: string } }
    expect(saved.session.startBase).toBe('origin/develop')
    const own = await (await json('POST', '/api/cw/start', { type: 'work', project: 'testproj', task: 'base-b', base: 'feature/sourcing-plus' })).json() as { session: { startBase?: string } }
    expect(own.session.startBase).toBe('origin/feature/sourcing-plus')
    expect((await json('POST', '/api/cw/start', { type: 'work', project: 'testproj', task: 'base-c', base: 'gone' })).status).toBe(400)
  })
})
