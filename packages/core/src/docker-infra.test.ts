import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildReport, checkSettings, Infra, DEFAULT_WARN_BYTES, type SystemDf, type ReportContext } from './docker-infra.js'
import { findDockerSocket, type DockerRequest } from './docker-api.js'
import { infraRoutes } from './infra-routes.js'
import type { CWSession } from './cw-types.js'

const GB = 1024 ** 3

function session(over: Partial<CWSession>): CWSession {
  return {
    project: 'atlas', type: 'task', account: 'work', worktree: '', notes: '', status: 'active',
    created: '2026-12-01', last_opened: '2026-12-01', opens: 1, ...over,
  }
}

const compose = (project: string, folder: string) => ({
  'com.docker.compose.project': project,
  'com.docker.compose.project.working_dir': folder,
})

const df: SystemDf = {
  Containers: [
    // an open session's stack, running
    { Id: 'c-live-db', Names: ['/atlas-a1-db-1'], State: 'running', Labels: compose('atlas-a1', '/w/atlas/.tasks/A-1'), Mounts: [{ Type: 'volume', Name: 'atlas-a1_pg' }], SizeRw: 10 },
    // a closed session's stack
    { Id: 'c-done-db', Names: ['/atlas-a2-db-1'], State: 'exited', Labels: compose('atlas-a2', '/w/atlas/.tasks/A-2'), Mounts: [{ Type: 'volume', Name: 'atlas-a2_pg' }], SizeRw: 5 },
    // a worktree that was deleted
    { Id: 'c-gone', Names: ['/old-db-1'], State: 'exited', Labels: compose('old', '/w/atlas/.tasks/gone'), Mounts: [{ Type: 'volume', Name: 'old_pg' }] },
    // a worktree folder with no session at all
    { Id: 'c-nosession', Names: ['/stray-db-1'], State: 'exited', Labels: compose('stray', '/w/atlas/.tasks/stray') },
    // a worktree with no session, still running
    { Id: 'c-nosession-live', Names: ['/busy-db-1'], State: 'running', Labels: compose('busy', '/w/atlas/.tasks/busy') },
    // the project's own stack, running with no session
    { Id: 'c-root', Names: ['/atlas-db'], State: 'running', Labels: compose('atlas', '/w/atlas'), Mounts: [{ Type: 'volume', Name: 'atlas_pg' }] },
    // started by the Supabase CLI, which leaves working_dir out
    { Id: 'c-supa', Names: ['/supabase_db_notes'], State: 'exited', Labels: { 'com.docker.compose.project': 'notes', 'com.supabase.cli.workdir': '/w/notes' } },
    // a builder started by hand
    { Id: 'c-loose', Names: ['/buildkit'], State: 'running', Labels: {} },
  ],
  Images: [
    { Id: 'sha256:used', RepoTags: ['postgres:17'], Size: 1 * GB, SharedSize: 0, Containers: 3 },
    { Id: 'sha256:old', RepoTags: ['postgres:15'], Size: 2 * GB, SharedSize: 0, Containers: 0 },
    { Id: 'sha256:dangling', RepoTags: ['<none>:<none>'], Size: 4 * GB, SharedSize: 1 * GB, Containers: 0 },
    { Id: 'sha256:uncounted', RepoTags: ['x:1'], Size: 9 * GB, Containers: -1 },
  ],
  Volumes: [
    { Name: 'atlas-a1_pg', UsageData: { Size: 1 * GB, RefCount: 1 } },
    { Name: 'atlas-a2_pg', UsageData: { Size: 2 * GB, RefCount: 1 } },
    { Name: 'old_pg', UsageData: { Size: 4 * GB, RefCount: 1 } },
    { Name: 'atlas_pg', UsageData: { Size: 8 * GB, RefCount: 1 } },
    { Name: 'anon1', UsageData: { Size: 1 * GB, RefCount: 0 }, Labels: { 'com.docker.compose.project': 'gone' } },
    { Name: 'seed', UsageData: { Size: 5 * GB, RefCount: 0 } },
  ],
  BuildCache: [{ ID: 'b1', Size: 100, InUse: false }, { ID: 'b2', Size: 50, InUse: true }, { ID: null, Size: 0 }],
}

const ctx = (over: Partial<ReportContext> = {}): ReportContext => ({
  sessions: [
    session({ worktree: '/w/atlas/.tasks/A-1', sessionDir: 'task-a-1', task: 'A-1' }),
    session({ worktree: '/w/atlas/.tasks/A-2', sessionDir: 'task-a-2', task: 'A-2', status: 'done' }),
  ],
  projects: { atlas: { path: '/w/atlas', account: 'work', type: 'app', registered: '' }, notes: { path: '/w/notes', account: 'work', type: 'app', registered: '' } },
  protectedVolumes: ['seed'],
  exists: (p) => p !== '/w/atlas/.tasks/gone',
  ...over,
})

describe('buildReport', () => {
  const report = buildReport(df, ctx())
  const stack = (name: string) => report.stacks.find(s => s.name === name)!

  it('groups compose containers by project and keeps loose containers alone', () => {
    expect(report.stacks.map(s => s.name).sort()).toEqual(['atlas', 'atlas-a1', 'atlas-a2', 'buildkit', 'busy', 'notes', 'old', 'stray'])
  })

  it('matches stacks to their session and project', () => {
    expect(stack('atlas-a1').session).toEqual({ project: 'atlas', sessionDir: 'task-a-1', label: 'A-1', status: 'active' })
    expect(stack('atlas-a1').project).toBe('atlas')
    expect(stack('notes').folder).toBe('/w/notes')
    expect(stack('notes').project).toBe('notes')
  })

  it('gives each stack a verdict', () => {
    expect([stack('atlas-a1').verdict, stack('atlas-a1').reason]).toEqual(['in-use', 'its session is open'])
    expect([stack('atlas-a2').verdict, stack('atlas-a2').reason]).toEqual(['orphan', 'its session is done'])
    expect([stack('old').verdict, stack('old').reason]).toEqual(['orphan', 'its folder no longer exists'])
    expect([stack('stray').verdict, stack('stray').reason]).toEqual(['orphan', 'no session owns its worktree'])
    expect([stack('atlas').verdict, stack('atlas').reason]).toEqual(['idle', 'running with no open session'])
    expect(stack('busy').verdict).toBe('idle')
    expect(stack('notes').verdict).toBe('stopped')
    expect(stack('buildkit').verdict).toBe('in-use')
  })

  it('calls the project\'s own stack in use while it holds open sessions\' environments', () => {
    const r = buildReport(df, ctx({ holders: { 'atlas-db': ['A-1', 'A-3'] } }))
    const atlas = r.stacks.find(s => s.name === 'atlas')!
    expect(atlas).toMatchObject({ verdict: 'in-use', reason: 'holds the databases of 2 open sessions (A-1, A-3)', holds: ['A-1', 'A-3'] })
    expect(r.totals.suggestions).toBe(report.totals.suggestions - 1)
    const stopped = buildReport({ ...df, Containers: df.Containers!.map(c => (c.Id === 'c-root' ? { ...c, State: 'exited' } : c)) }, ctx({ holders: { 'atlas-db': ['A-1'] } }))
    expect(stopped.stacks.find(s => s.name === 'atlas')!).toMatchObject({ verdict: 'stopped', reason: 'stopped, the databases of 1 open session (A-1) are in it' })
    expect(stack('atlas').holds).toBeUndefined()
  })

  it('never calls an active session\'s stack orphaned, even when its folder is gone', () => {
    const r = buildReport(df, ctx({ sessions: [session({ worktree: '/w/atlas/.tasks/gone', sessionDir: 'task-gone', task: 'gone' })] }))
    expect(r.stacks.find(s => s.name === 'old')!).toMatchObject({ verdict: 'stopped', reason: 'stopped, its session is still open' })
  })

  it('puts orphans first, then idle stacks', () => {
    expect(report.stacks.slice(0, 3).map(s => s.verdict)).toEqual(['orphan', 'orphan', 'orphan'])
    expect(report.stacks[3].verdict).toBe('idle')
    expect(report.stacks[0].name).toBe('old')
  })

  it('counts what a stack removal frees', () => {
    expect(stack('atlas-a2').reclaimable).toBe(2 * GB + 5)
  })

  it('lists only images Docker counted as unused, without their shared layers', () => {
    expect(report.unusedImages.map(i => [i.id, i.tags, i.size])).toEqual([
      ['sha256:dangling', [], 3 * GB],
      ['sha256:old', ['postgres:15'], 2 * GB],
    ])
  })

  it('lists loose volumes and marks protected ones', () => {
    expect(report.looseVolumes).toEqual([
      { name: 'seed', size: 5 * GB, protected: true },
      { name: 'anon1', size: 1 * GB, protected: false, compose: 'gone' },
    ])
  })

  it('totals what the suggestions free, leaving protected volumes out', () => {
    expect(report.buildCache).toEqual({ entries: 2, reclaimable: 100 })
    // orphans 2GB+5 + 4GB + 0, images 5GB, loose volume 1GB, build cache 100
    expect(report.totals.reclaimable).toBe(12 * GB + 105)
    expect(report.totals.suggestions).toBe(5)
    expect(report.totals.running).toBe(4)
  })

  it('breaks the disk down by kind', () => {
    // images 1+2+4+9, volumes 21, containers 15, cache 150
    expect(report.disk).toEqual({ images: 16 * GB, volumes: 21 * GB, containers: 15, buildCache: 150, total: 37 * GB + 165 })
    expect(buildReport({ ...df, LayersSize: 5 }, ctx()).disk.images).toBe(5)
  })

  it('never counts a protected volume in a stack as reclaimable', () => {
    const r = buildReport(df, ctx({ protectedVolumes: ['atlas-a2_pg'] }))
    expect(r.stacks.find(s => s.name === 'atlas-a2')!.reclaimable).toBe(5)
  })
})

describe('checkSettings', () => {
  it('accepts names and a threshold', () => {
    expect(checkSettings({ protectedVolumes: ['a', 'a', 'b_c.d'], warnBytes: 5 }).settings).toEqual({ protectedVolumes: ['a', 'b_c.d'], warnBytes: 5 })
  })
  it('refuses odd volume names and thresholds', () => {
    expect(checkSettings({ protectedVolumes: ['../x'], warnBytes: 5 }).error).toBeTruthy()
    expect(checkSettings({ protectedVolumes: [], warnBytes: -1 }).error).toBeTruthy()
    expect(checkSettings(null).error).toBeTruthy()
  })
})

describe('findDockerSocket', () => {
  it('prefers FORGE_DOCKER_SOCKET, then Kiri, then the standard socket', () => {
    expect(findDockerSocket({ FORGE_DOCKER_SOCKET: 'unix:///x.sock' }, () => true, '/h')).toEqual({ runtime: 'custom', path: '/x.sock' })
    expect(findDockerSocket({}, () => true, '/h')).toEqual({ runtime: 'kiri', path: '/h/.kiri/run/docker.sock' })
    expect(findDockerSocket({}, p => p === '/var/run/docker.sock', '/h')).toEqual({ runtime: 'docker', path: '/var/run/docker.sock' })
    expect(findDockerSocket({}, () => false, '/h')).toBeNull()
  })
})

describe('Infra and its routes', () => {
  let dir: string
  let calls: DockerRequest[]
  let infra: Infra
  let app: ReturnType<typeof infraRoutes>

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'infra-'))
    calls = []
    infra = new Infra({
      settingsFile: join(dir, 'infra.json'),
      socket: { runtime: 'kiri', path: '/k.sock' },
      call: async (req) => {
        calls.push(req)
        if (req.path === '/system/df') return structuredClone(df)
        if (req.path === '/containers/json') return []
        if (req.path === '/info') return { NCPU: 2, MemTotal: 8 * GB, ServerVersion: '27' }
        if (req.path === '/build/prune') return { SpaceReclaimed: 100 }
        if (req.path.includes('c-live-db') && req.method === 'POST') throw new Error('boom')
        return null
      },
      sessions: () => ctx().sessions,
      projects: () => ctx().projects,
      exists: ctx().exists,
    })
    app = infraRoutes(infra)
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  const post = (path: string, body: unknown) => app.request(path, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } })

  it('takes mounts from /containers/json when /system/df leaves them out', async () => {
    const bare = structuredClone(df)
    for (const c of bare.Containers!) delete c.Mounts
    const withList = new Infra({
      settingsFile: join(dir, 'y.json'), socket: { runtime: 'kiri', path: '/k.sock' },
      call: async (req) => req.path === '/system/df' ? structuredClone(bare) : df.Containers,
      sessions: () => ctx().sessions, projects: () => ctx().projects, exists: ctx().exists,
    })
    const r = (await withList.status()).report!
    expect(r.stacks.find(s => s.name === 'atlas-a2')!.volumes.map(v => v.name)).toEqual(['atlas-a2_pg'])
  })

  it('reports the runtime, the default threshold and the report', async () => {
    const res = await app.request('/status')
    const body = await res.json() as { runtime: string; reachable: boolean; warnBytes: number; report: { totals: { suggestions: number } } }
    expect(body.runtime).toBe('kiri')
    expect((body as unknown as { info: unknown }).info).toEqual({ cpus: 2, memory: 8 * GB, version: '27' })
    expect(body.reachable).toBe(true)
    expect(body.warnBytes).toBe(DEFAULT_WARN_BYTES)
    expect(body.report.totals.suggestions).toBe(5)
  })

  it('says Docker is unreachable instead of failing', async () => {
    const down = new Infra({ settingsFile: join(dir, 'x.json'), socket: null, sessions: () => [], projects: () => ({}) })
    const body = await (await infraRoutes(down).request('/status')).json() as { reachable: boolean; error: string }
    expect(body.reachable).toBe(false)
    expect(body.error).toMatch(/Kiri/)
  })

  it('removes nothing without confirm', async () => {
    expect((await post('/remove', { containers: ['c-done-db'] })).status).toBe(400)
    expect((await post('/prune-build-cache', {})).status).toBe(400)
    expect(calls.filter(c => c.method === 'DELETE')).toEqual([])
  })

  it('refuses ids the last reading did not list', async () => {
    const res = await post('/remove', { confirm: true, containers: ['someone-else'] })
    expect(res.status).toBe(409)
    expect(calls.filter(c => c.method === 'DELETE')).toEqual([])
  })

  it('refuses ids that are not ids', async () => {
    expect((await post('/remove', { confirm: true, volumes: ['../etc'] })).status).toBe(400)
  })

  it('removes containers with their anonymous volumes, then volumes, then images, never forcing images', async () => {
    await app.request('/status')
    const res = await post('/remove', { confirm: true, containers: ['c-done-db'], volumes: ['atlas-a2_pg'], images: ['sha256:old'] })
    expect(res.status).toBe(200)
    expect(calls.filter(c => c.method === 'DELETE').map(c => [c.path, c.query])).toEqual([
      ['/containers/c-done-db', { force: '1', v: '1' }],
      ['/volumes/atlas-a2_pg', undefined],
      ['/images/sha256%3Aold', undefined],
    ])
  })

  it('skips protected volumes even when asked', async () => {
    infra.saveSettings({ protectedVolumes: ['seed'], warnBytes: 1 })
    const body = await (await post('/remove', { confirm: true, volumes: ['seed', 'anon1'] })).json() as { skipped: string[] }
    expect(body.skipped).toEqual(['seed'])
    expect(calls.filter(c => c.method === 'DELETE').map(c => c.path)).toEqual(['/volumes/anon1'])
  })

  it('stops containers and reports each one', async () => {
    const body = await (await post('/stop', { containers: ['c-root', 'c-live-db'] })).json() as { results: Array<{ target: string; ok: boolean; error?: string }> }
    expect(body.results).toEqual([{ target: 'c-root', ok: true }, { target: 'c-live-db', ok: false, error: 'boom' }])
    expect(calls.find(c => c.method === 'POST')?.query).toEqual({ t: '10' })
  })

  it('prunes the build cache', async () => {
    expect(await (await post('/prune-build-cache', { confirm: true })).json()).toEqual({ reclaimed: 100 })
  })

  it('keeps settings and validates them', async () => {
    const put = (body: unknown) => app.request('/settings', { method: 'PUT', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } })
    expect((await put({ protectedVolumes: ['x'], warnBytes: 1 })).status).toBe(200)
    expect(JSON.parse(readFileSync(join(dir, 'infra.json'), 'utf8'))).toEqual({ protectedVolumes: ['x'], warnBytes: 1 })
    expect((await put({ protectedVolumes: 'x' })).status).toBe(400)
    expect(await (await app.request('/settings')).json()).toEqual({ protectedVolumes: ['x'], warnBytes: 1 })
  })
})
