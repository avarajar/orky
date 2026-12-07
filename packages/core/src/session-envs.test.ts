import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SessionEnvs, dbName, resolveVars, templateName, checkConfig, DEFAULT_VARS } from './session-envs.js'
import { demux, type DockerRequest } from './docker-api.js'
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

describe('demux', () => {
  it('splits Docker\'s exec frames into stdout and stderr', () => {
    const f = (k: number, t: string) => { const b = Buffer.from(t); const h = Buffer.alloc(8); h[0] = k; h.writeUInt32BE(b.length, 4); return Buffer.concat([h, b]) }
    expect(demux(Buffer.concat([f(1, 'a'), f(2, 'oops'), f(1, 'b')]))).toEqual({ stdout: 'ab', stderr: 'oops' })
    expect(demux(Buffer.from('plain text'))).toEqual({ stdout: 'plain text', stderr: '' })
  })
})
