import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, statSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SessionEnvs, envHolders, dbName, resolveVars, templateName, checkConfig, DEFAULT_VARS, envNames, suggestVars, composeWithPostgres } from './session-envs.js'
import { DockerApiError, demux, type DockerRequest } from './docker-api.js'
import type { InfraReport } from './docker-infra.js'

// a Postgres and a Redis that answer the commands SessionEnvs sends through docker exec
function fakeDocker() {
  const dbs = new Set(['postgres', 'app_dev'])
  const connections: Record<string, number> = {}
  const flushed: string[] = []
  const statements: string[] = []
  const execs = new Map<string, string[]>()
  let n = 0
  const frame = (text: string, kind = 1) => {
    const body = Buffer.from(text)
    const head = Buffer.alloc(8)
    head[0] = kind
    head.writeUInt32BE(body.length, 4)
    return Buffer.concat([head, body])
  }
  const run = (cmd: string[]): { code: number; out: string; err: string } => {
    if (cmd[0] === 'redis-cli') { flushed.push(cmd[2]); return { code: 0, out: 'OK\n', err: '' } }
    const q = cmd[cmd.length - 1]
    statements.push(q)
    let m: RegExpMatchArray | null
    if ((m = q.match(/^create database "([^"]+)" template "([^"]+)"/))) {
      if (!dbs.has(m[2])) return { code: 1, out: '', err: `ERROR:  template database "${m[2]}" does not exist` }
      dbs.add(m[1]); return { code: 0, out: 'CREATE DATABASE', err: '' }
    }
    if ((m = q.match(/^drop database if exists "([^"]+)"/))) { dbs.delete(m[1]); return { code: 0, out: '', err: '' } }
    if ((m = q.match(/^select 1 from pg_database where datname = '([^']+)'/))) return { code: 0, out: dbs.has(m[1]) ? '1\n' : '', err: '' }
    if ((m = q.match(/datname = '([^']+)' and pid/))) return { code: 0, out: `${connections[m[1]] ?? 0}\n`, err: '' }
    if (q.startsWith('select datname from pg_database')) return { code: 0, out: [...dbs].sort().join('\n'), err: '' }
    if ((m = q.match(/^select pg_database_size\('([^']+)'\)/))) return { code: 0, out: '4096\n', err: '' }
    if ((m = q.match(/pg_database_size\(datname\) from pg_database where datname = '([^']+)'/))) return { code: 0, out: dbs.has(m[1]) ? '4096\n' : '', err: '' }
    return { code: 0, out: '', err: '' }
  }
  const results = new Map<string, number>()
  const call = async (req: DockerRequest): Promise<unknown> => {
    if (req.path.endsWith('/exec') && req.method === 'POST') { const id = `e${n++}`; execs.set(id, (req.body as { Cmd: string[] }).Cmd); return { Id: id } }
    let m: RegExpMatchArray | null
    if ((m = req.path.match(/^\/exec\/([^/]+)\/start$/))) {
      const r = run(execs.get(m[1])!)
      results.set(m[1], r.code)
      return Buffer.concat([frame(r.out), ...(r.err ? [frame(r.err, 2)] : [])])
    }
    if ((m = req.path.match(/^\/exec\/([^/]+)\/json$/))) return { ExitCode: results.get(m[1]) }
    if (req.path === '/containers/app_pg/json') return { Config: { Env: ['POSTGRES_USER=dev', 'POSTGRES_PASSWORD=p@ss', 'POSTGRES_DB=app_dev'] }, State: { Running: true }, NetworkSettings: { Ports: { '5432/tcp': [{ HostPort: '5432' }] } } }
    if (req.path === '/containers/app_redis/json') return { Config: { Env: [] }, State: { Running: true }, NetworkSettings: { Ports: { '6379/tcp': [{ HostPort: '6379' }] } } }
    throw new Error(`unexpected ${req.method ?? 'GET'} ${req.path}`)
  }
  return { call, dbs, connections, flushed, statements }
}

const report = { stacks: [{ project: 'app', containers: [
  { id: '1', name: 'app_pg', image: 'docker.io/postgres:16-alpine', state: 'running' },
  { id: '2', name: 'app_redis', image: 'redis:6-alpine', state: 'running' },
] }] } as unknown as InfraReport

const CONFIG = { enabled: true, postgres: { container: 'app_pg', user: 'dev', port: 5432, source: 'app_dev' }, redis: { container: 'app_redis', port: 6379 }, vars: DEFAULT_VARS }

describe('naming and templates', () => {
  it('names a database per session that pytest can prefix', () => {
    expect(dbName('app', 'task-ABC-123')).toBe('app_abc_123')
    expect(dbName('my-app', 'review-pr-45')).toBe('my_app_r_pr_45')
    expect(dbName('app', `task-${'x'.repeat(80)}`).length).toBeLessThanOrEqual(58)
    expect(templateName('My App')).toBe('orky_tpl_my_app')
  })

  it('fills templates and leaves out a variable whose service is not set up', () => {
    expect(resolveVars(DEFAULT_VARS, { 'pg.user': 'dev', 'pg.password': 'p@ss/x', 'pg.port': 5432, db: 'app_s1', 'redis.port': null, 'redis.index': null }))
      .toEqual({ DATABASE_URL: 'postgres://dev:p%40ss/x@localhost:5432/app_s1' })
  })

  it('checks a config', () => {
    expect(checkConfig(CONFIG).config).toEqual(CONFIG)
    expect(checkConfig({ ...CONFIG, postgres: { ...CONFIG.postgres, source: 'x"; drop' } }).error).toMatch(/source/)
    expect(checkConfig({ ...CONFIG, vars: { 'bad name': 'x' } }).error).toMatch(/vars/)
  })
})

describe('SessionEnvs', () => {
  let dir: string
  let docker: ReturnType<typeof fakeDocker>
  let envs: SessionEnvs

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'envs-'))
    docker = fakeDocker()
    envs = new SessionEnvs({ dataDir: dir, call: () => docker.call, report: async () => report })
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('detects the project\'s Postgres and Redis with their ports and databases', async () => {
    expect(await envs.detect('app')).toEqual({
      postgres: { container: 'app_pg', user: 'dev', port: 5432, databases: ['app_dev'], defaultDb: 'app_dev' },
      redis: { container: 'app_redis', port: 6379 },
      vars: DEFAULT_VARS,
    })
  })

  it('makes the template, refusing while something uses the source', async () => {
    envs.saveConfig('app', CONFIG)
    docker.connections.app_dev = 2
    await expect(envs.createTemplate('app')).rejects.toThrow(/2 connection/)
    docker.connections.app_dev = 0
    expect(await envs.createTemplate('app')).toEqual({ template: 'orky_tpl_app', size: 4096 })
    expect(docker.dbs.has('orky_tpl_app')).toBe(true)
  })

  it('does nothing for a project that is not enabled', async () => {
    envs.saveConfig('app', { ...CONFIG, enabled: false })
    expect(await envs.provision('app', 'task-s1')).toBeNull()
  })

  it('asks for the base copy before the first session', async () => {
    envs.saveConfig('app', CONFIG)
    await expect(envs.provision('app', 'task-s1')).rejects.toThrow(/base copy/)
  })

  it('gives each session its database and Redis index, and keeps the file private', async () => {
    envs.saveConfig('app', CONFIG)
    await envs.createTemplate('app')
    const a = await envs.provision('app', 'task-s1')
    const b = await envs.provision('app', 'task-s2')
    expect(a).toMatchObject({ db: 'app_s1', redisIndex: 1, vars: { DATABASE_URL: 'postgres://dev:p%40ss@localhost:5432/app_s1', REDIS_URL: 'redis://localhost:6379/1' } })
    expect(b).toMatchObject({ db: 'app_s2', redisIndex: 2 })
    expect(docker.dbs.has('app_s1')).toBe(true)
    expect(envs.envFor('app', 'task-s1')).toEqual(a!.vars)
    const file = join(dir, 'session-envs', 'app__task-s1.json')
    expect(statSync(file).mode & 0o777).toBe(0o600)
    // provisioning again is a no-op
    expect(await envs.provision('app', 'task-s1')).toEqual(a)
  })

  it('drops the database and its test_ twin, flushes the index and forgets the session on teardown', async () => {
    envs.saveConfig('app', CONFIG)
    await envs.createTemplate('app')
    await envs.provision('app', 'task-s1')
    docker.dbs.add('test_app_s1')
    expect(await envs.teardown('app', 'task-s1')).toEqual({ dropped: ['app_s1', 'test_app_s1'] })
    expect(docker.dbs.has('app_s1') || docker.dbs.has('test_app_s1')).toBe(false)
    expect(docker.flushed).toEqual(['1'])
    expect(envs.envFor('app', 'task-s1')).toBeNull()
    // the freed index is reused
    expect((await envs.provision('app', 'task-s3'))!.redisIndex).toBe(1)
  })

  it('never builds SQL from a name it did not check', async () => {
    envs.saveConfig('app', CONFIG)
    await envs.createTemplate('app')
    await envs.provision('app', 'task-a"b; drop')
    expect(docker.statements.every(s => !s.includes('; drop'))).toBe(true)
  })
})

describe('envHolders', () => {
  it('names the containers that hold open sessions\' databases and Redis indexes', () => {
    const env = (sessionDir: string, db: string | null, redisIndex: number | null) => ({ project: 'app', sessionDir, db, redisIndex, created: '', vars: {} })
    const open = [{ project: 'app', sessionDir: 'task-a', label: 'A' }, { project: 'app', sessionDir: 'task-b', label: 'B' }]
    expect(envHolders([env('task-a', 'app_a', 1), env('task-b', 'app_b', null), env('task-done', 'app_d', 3)], { app: CONFIG }, open))
      .toEqual({ app_pg: ['A', 'B'], app_redis: ['A'] })
    expect(envHolders([env('task-a', 'app_a', 1)], {}, open)).toEqual({})
  })
})

describe('demux', () => {
  it('splits Docker\'s exec frames into stdout and stderr', () => {
    const f = (k: number, t: string) => { const b = Buffer.from(t); const h = Buffer.alloc(8); h[0] = k; h.writeUInt32BE(b.length, 4); return Buffer.concat([h, b]) }
    expect(demux(Buffer.concat([f(1, 'a'), f(2, 'oops'), f(1, 'b')]))).toEqual({ stdout: 'ab', stderr: 'oops' })
    expect(demux(Buffer.from('plain text'))).toEqual({ stdout: 'plain text', stderr: '' })
  })
})


describe('reading a project for its variables and its Postgres', () => {
  it('reads only names from env files', () => {
    expect(envNames('# c\nexport DATABASE_URL=postgres://x\nDEBUG=1\nlower=no\nDEBUG=2\n')).toEqual(['DATABASE_URL', 'DEBUG'])
  })

  it('maps the names an app uses to pieces', () => {
    expect(suggestVars(['DATABASE_URL', 'REDIS_URL', 'SECRET_KEY'], { redis: true })).toEqual({ DATABASE_URL: DEFAULT_VARS.DATABASE_URL, REDIS_URL: DEFAULT_VARS.REDIS_URL })
    expect(suggestVars(['DB_HOST', 'DB_NAME', 'DB_USER', 'DB_PASSWORD', 'DB_PORT'], { redis: false })).toEqual({ DB_HOST: 'localhost', DB_NAME: '{db}', DB_USER: '{pg.user}', DB_PASSWORD: '{pg.password}', DB_PORT: '{pg.port}' })
    expect(suggestVars(['CELERY_BROKER_URL'], { redis: false })).toEqual({ DATABASE_URL: DEFAULT_VARS.DATABASE_URL })
    expect(suggestVars([], { redis: true })).toEqual(DEFAULT_VARS)
  })

  it('finds a compose file with a Postgres service and names the service', () => {
    const dir = mkdtempSync(join(tmpdir(), 'compose-'))
    writeFileSync(join(dir, 'docker-compose.local.yaml'), 'services:\n  db:\n    image: docker.io/postgres:16-alpine\n  redis:\n    image: redis:7\n')
    expect(composeWithPostgres(dir)).toEqual({ file: 'docker-compose.local.yaml', service: 'db', redis: 'redis' })
    rmSync(dir, { recursive: true, force: true })
    expect(composeWithPostgres(dir)).toBeNull()
  })
})

describe('turning a project on in one click', () => {
  let dir: string
  let repo: string
  let docker: ReturnType<typeof fakeDocker>
  let envs: SessionEnvs
  let now = Date.parse('2026-12-01T00:00:00Z')
  const started: string[] = []
  let failPsql: string | null = null
  const composed: Array<{ cwd: string; file: string; services: string[] }> = []

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'envs-'))
    repo = mkdtempSync(join(tmpdir(), 'repo-'))
    writeFileSync(join(repo, '.env.example'), 'DB_NAME=x\nDB_USER=x\nDB_PASSWORD=x\nREDIS_URL=x\n')
    docker = fakeDocker()
    const call = async (req: DockerRequest) => {
      const m = req.path.match(/^\/containers\/([^/]+)\/start$/)
      if (m) {
        started.push(m[1])
        for (const st of stopped.stacks) for (const c of st.containers) if (c.id === m[1] || c.name === m[1]) c.state = 'running'
        return null
      }
      const shopRunning = (n: string) => stopped.stacks.flatMap(st => st.containers).some(c => c.name === n && c.state === 'running')
      if (req.path === '/containers/gone_pg/json') throw new DockerApiError('No such container: gone_pg', 404)
      if (failPsql && req.path === '/containers/app_pg/exec') return { Id: 'bad' }
      if (failPsql && req.path === '/exec/bad/start') { const body = Buffer.from(failPsql); const head = Buffer.alloc(8); head[0] = 2; head.writeUInt32BE(body.length, 4); return Buffer.concat([head, body]) }
      if (failPsql && req.path === '/exec/bad/json') return { ExitCode: 2 }
      // Docker refuses an exec in a stopped container
      if (req.path === '/containers/shop_pg/exec' && !shopRunning('shop_pg')) throw new Error('container shop_pg is not running')
      if (req.path === '/containers/shop_pg/json') return { Config: { Env: ['POSTGRES_USER=shop', 'POSTGRES_PASSWORD=x', 'POSTGRES_DB=app_dev'] }, State: { Running: shopRunning('shop_pg') }, NetworkSettings: { Ports: { '5432/tcp': [{ HostPort: '5433' }] } } }
      if (req.path === '/containers/shop_redis/json') return { Config: { Env: [] }, State: { Running: shopRunning('shop_redis') }, NetworkSettings: { Ports: { '6379/tcp': [{ HostPort: '6380' }] } } }
      return docker.call(req)
    }
    const stopped: { stacks: Array<{ project: string; containers: Array<{ id: string; name: string; image: string; state: string }> }> } = { stacks: [
      { project: 'app', containers: [{ id: '1', name: 'app_pg', image: 'postgres:16', state: 'running' }, { id: '2', name: 'app_redis', image: 'redis:6-alpine', state: 'running' }] },
      { project: 'shop', containers: [{ id: '9', name: 'shop_pg', image: 'postgres:15', state: 'exited' }, { id: '8', name: 'shop_redis', image: 'redis:7', state: 'exited' }] },
    ] }
    composed.length = 0
    envs = new SessionEnvs({
      dataDir: dir, call: () => call, report: async () => stopped as unknown as InfraReport, now: () => now, waitMs: 5000,
      composeUp: async (cwd, file, services) => { composed.push({ cwd, file, services }); return { code: 0, output: '' } },
      projects: () => ({ app: { path: repo, account: 'w', type: 'app', registered: '' }, 'app-two': { path: repo, account: 'w', type: 'app', registered: '' }, shop: { path: '/nowhere', account: 'w', type: 'app', registered: '' }, blog: { path: repo + '-none', account: 'w', type: 'app', registered: '' } }),
    })
  })
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); rmSync(repo, { recursive: true, force: true }) })

  it('says what each project needs', async () => {
    expect((await envs.overview()).map(p => [p.project, p.state])).toEqual([['app', 'ready'], ['shop', 'stopped'], ['app-two', 'none'], ['blog', 'none']])
  })

  it('starts a project\'s stopped Postgres and Redis, and refuses a project without one', async () => {
    expect(await envs.startPostgres('shop')).toEqual({ started: ['shop_pg', 'shop_redis'] })
    expect(started).toEqual(['9', '8'])
    await expect(envs.startPostgres('blog')).rejects.toThrow(/no Postgres in Docker/)
  })

  it('turns on a project whose Postgres is stopped, starting it first', async () => {
    started.length = 0
    const r = await envs.turnOn('shop')
    expect(started).toEqual(['9', '8'])
    expect(r.copy).toEqual({ template: 'orky_tpl_shop', size: 4096 })
    expect(r.config).toMatchObject({ enabled: true, postgres: { container: 'shop_pg', port: 5433 } })
  })

  it('starts a configured project\'s stopped Postgres when the copy or a session needs it', async () => {
    envs.saveConfig('shop', { enabled: true, postgres: { container: 'shop_pg', user: 'shop', port: 5433, source: 'app_dev' }, redis: { container: 'shop_redis', port: 6380 }, vars: DEFAULT_VARS })
    started.length = 0
    expect(await envs.createTemplate('shop')).toEqual({ template: 'orky_tpl_shop', size: 4096 })
    expect(started).toEqual(['shop_pg', 'shop_redis'])
    expect((await envs.overview()).find(o => o.project === 'shop')).toMatchObject({ state: 'on', running: true })
  })

  it('does not call a base copy missing while its Postgres is stopped', async () => {
    envs.saveConfig('shop', { enabled: true, postgres: { container: 'shop_pg', user: 'shop', port: 5433, source: 'app_dev' }, vars: DEFAULT_VARS, copiedAt: '2026-11-30T00:00:00Z' })
    expect(await envs.templateInfo('shop')).toEqual({ template: 'orky_tpl_shop', exists: null, size: null, postgres: 'stopped' })
    await envs.createTemplate('shop')
    expect(await envs.templateInfo('shop')).toEqual({ template: 'orky_tpl_shop', exists: true, size: 4096, postgres: 'running' })
  })

  it('tells a gone Postgres container and a failing psql apart from a stopped one', async () => {
    envs.saveConfig('gone', { enabled: true, postgres: { container: 'gone_pg', user: 'x', port: 5432, source: 'app_dev' }, vars: DEFAULT_VARS })
    expect(await envs.templateInfo('gone')).toEqual({ template: 'orky_tpl_gone', exists: null, size: null, postgres: 'gone' })
    envs.saveConfig('app', { enabled: true, postgres: { container: 'app_pg', user: 'nobody', port: 5432, source: 'app_dev' }, vars: DEFAULT_VARS })
    failPsql = 'FATAL:  role "nobody" does not exist'
    expect(await envs.templateInfo('app')).toEqual({ template: 'orky_tpl_app', exists: null, size: null, postgres: 'running', error: 'FATAL:  role "nobody" does not exist' })
    failPsql = null
  })

  it('starts a compose Postgres nothing has started, with its Redis', async () => {
    writeFileSync(join(repo, 'compose.yaml'), 'services:\n  db:\n    image: postgres:16\n  cache:\n    image: redis:7\n')
    expect(await envs.startPostgres('app-two')).toEqual({ started: ['db', 'cache'] })
    expect(composed).toEqual([{ cwd: repo, file: 'compose.yaml', services: ['db', 'cache'] }])
  })

  it('turns on with the container\'s database, the repo\'s variable names and a fresh base copy', async () => {
    const r = await envs.turnOn('app')
    expect(r.copy).toEqual({ template: 'orky_tpl_app', size: 4096 })
    expect(r.files).toEqual(['.env.example'])
    expect(r.config).toMatchObject({ enabled: true, postgres: { source: 'app_dev' }, vars: { DB_NAME: '{db}', DB_USER: '{pg.user}', DB_PASSWORD: '{pg.password}', REDIS_URL: DEFAULT_VARS.REDIS_URL }, copiedAt: '2026-12-01T00:00:00.000Z' })
    expect((await envs.overview())[0]).toMatchObject({ project: 'app', state: 'on' })
  })

  it('keeps the setup switched off when the copy cannot be made yet', async () => {
    docker.connections.app_dev = 1
    const r = await envs.turnOn('app')
    expect(r.copy).toBeNull()
    expect(r.error).toMatch(/1 connection/)
    expect(r.config.enabled).toBe(false)
  })

  it('makes an old base copy again, and leaves a recent one', async () => {
    await envs.turnOn('app')
    now += 2 * 86_400_000
    expect(await envs.refreshStale()).toEqual([])
    now += 6 * 86_400_000
    expect(await envs.refreshStale()).toEqual([{ project: 'app', refreshed: true }])
    expect(JSON.parse(readFileSync(join(dir, 'session-envs.json'), 'utf8')).app.copiedAt).toBe(new Date(now).toISOString())
    docker.connections.app_dev = 2
    now += 8 * 86_400_000
    expect((await envs.refreshStale())[0]).toMatchObject({ project: 'app', refreshed: false })
  })
})
