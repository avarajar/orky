import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { dockerExec, type DockerCall } from './docker-api.js'
import type { InfraReport } from './docker-infra.js'

// One database per session on the project's own Postgres, and one Redis index; spec: phase 2, first cut

export interface PostgresTarget { container: string; user: string; port: number; source: string }
export interface RedisTarget { container: string; port: number }

export interface EnvConfig {
  enabled: boolean
  postgres?: PostgresTarget
  redis?: RedisTarget
  // name → template with {pg.user} {pg.password} {pg.port} {db} {redis.port} {redis.index}
  vars: Record<string, string>
}

export interface SessionEnv {
  project: string
  sessionDir: string
  db: string | null
  redisIndex: number | null
  created: string
  vars: Record<string, string>
}

export interface Detected {
  postgres: (Omit<PostgresTarget, 'source'> & { databases: string[]; defaultDb: string | null }) | null
  redis: RedisTarget | null
  vars: Record<string, string>
}

export class SessionEnvError extends Error {
  constructor(message: string, readonly status: 400 | 404 | 409 | 502 = 400) {
    super(message)
  }
}

export const DEFAULT_VARS: Record<string, string> = {
  DATABASE_URL: 'postgres://{pg.user}:{pg.password}@localhost:{pg.port}/{db}',
  REDIS_URL: 'redis://localhost:{redis.port}/{redis.index}',
}

const DB_RE = /^[a-z0-9_]{1,63}$/
const SOURCE_RE = /^[A-Za-z0-9_.-]{1,63}$/
const CONTAINER_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/
const VAR_NAME_RE = /^[A-Z_][A-Z0-9_]{0,63}$/
const MAX_REDIS_INDEX = 15

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')

export const templateName = (project: string) => `orky_tpl_${slug(project)}`.slice(0, 63)

// <project>_<session>, short enough for Postgres and for pytest's test_ prefix
export function dbName(project: string, sessionDir: string): string {
  const name = `${slug(project)}_${slug(sessionDir.replace(/^task-|^review-/, (m) => (m === 'review-' ? 'r_' : '')))}`
  return name.slice(0, 58).replace(/_+$/, '')
}

export function resolveVars(templates: Record<string, string>, values: Record<string, string | number | null>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [name, tpl] of Object.entries(templates)) {
    let missing = false
    const value = tpl.replace(/\{([a-z.]+)\}/g, (_, key: string) => {
      const v = values[key]
      if (v === null || v === undefined) { missing = true; return '' }
      return encodeURIComponent(String(v)).replace(/%2F/g, '/')
    })
    // a variable whose service is not set up is left out rather than half-filled
    if (!missing) out[name] = value
  }
  return out
}

export function checkConfig(input: unknown): { config?: EnvConfig; error?: string } {
  if (!input || typeof input !== 'object') return { error: 'config must be an object' }
  const c = input as Record<string, unknown>
  const pg = c.postgres as Record<string, unknown> | undefined
  const rd = c.redis as Record<string, unknown> | undefined
  const vars = c.vars as Record<string, unknown> | undefined
  if (pg !== undefined && pg !== null) {
    if (typeof pg.container !== 'string' || !CONTAINER_RE.test(pg.container)) return { error: 'postgres.container is not a container name' }
    if (typeof pg.user !== 'string' || !SOURCE_RE.test(pg.user)) return { error: 'postgres.user is not a user name' }
    if (typeof pg.source !== 'string' || !SOURCE_RE.test(pg.source)) return { error: 'postgres.source is not a database name' }
    if (typeof pg.port !== 'number' || pg.port < 1 || pg.port > 65535) return { error: 'postgres.port is not a port' }
  }
  if (rd !== undefined && rd !== null) {
    if (typeof rd.container !== 'string' || !CONTAINER_RE.test(rd.container)) return { error: 'redis.container is not a container name' }
    if (typeof rd.port !== 'number' || rd.port < 1 || rd.port > 65535) return { error: 'redis.port is not a port' }
  }
  if (!vars || typeof vars !== 'object' || Object.entries(vars).some(([k, v]) => !VAR_NAME_RE.test(k) || typeof v !== 'string' || v.length > 500)) {
    return { error: 'vars must map NAME to a template' }
  }
  return {
    config: {
      enabled: c.enabled === true,
      ...(pg ? { postgres: { container: pg.container as string, user: pg.user as string, port: pg.port as number, source: pg.source as string } } : {}),
      ...(rd ? { redis: { container: rd.container as string, port: rd.port as number } } : {}),
      vars: vars as Record<string, string>,
    },
  }
}

const sql = (s: string) => `"${s}"`

export interface SessionEnvsOptions {
  dataDir: string
  call: () => DockerCall | null
  report: () => Promise<InfraReport | null>
}

export class SessionEnvs {
  private readonly configFile: string
  private readonly sessionsDir: string

  constructor(private readonly opts: SessionEnvsOptions) {
    this.configFile = join(opts.dataDir, 'session-envs.json')
    this.sessionsDir = join(opts.dataDir, 'session-envs')
  }

  configs(): Record<string, EnvConfig> {
    try {
      const raw = JSON.parse(readFileSync(this.configFile, 'utf8')) as Record<string, unknown>
      const out: Record<string, EnvConfig> = {}
      for (const [project, c] of Object.entries(raw)) { const { config } = checkConfig(c); if (config) out[project] = config }
      return out
    } catch { return {} }
  }

  saveConfig(project: string, input: unknown): EnvConfig {
    const { config, error } = checkConfig(input)
    if (!config) throw new SessionEnvError(error ?? 'invalid config')
    const all = this.configs()
    all[project] = config
    mkdirSync(this.opts.dataDir, { recursive: true })
    writeFileSync(this.configFile, JSON.stringify(all, null, 2))
    return config
  }

  private docker(): DockerCall {
    const call = this.opts.call()
    if (!call) throw new SessionEnvError('Docker is not reachable', 502)
    return call
  }

  private async inspect(container: string): Promise<{ env: Record<string, string>; ports: Record<string, number>; running: boolean }> {
    const info = await this.docker()({ path: `/containers/${encodeURIComponent(container)}/json` }) as {
      Config?: { Env?: string[] }
      State?: { Running?: boolean }
      NetworkSettings?: { Ports?: Record<string, Array<{ HostPort?: string }> | null> }
    }
    const env: Record<string, string> = {}
    for (const e of info.Config?.Env ?? []) { const i = e.indexOf('='); if (i > 0) env[e.slice(0, i)] = e.slice(i + 1) }
    const ports: Record<string, number> = {}
    for (const [k, v] of Object.entries(info.NetworkSettings?.Ports ?? {})) { const p = Number(v?.[0]?.HostPort); if (p) ports[k] = p }
    return { env, ports, running: info.State?.Running === true }
  }

  private async psql(pg: { container: string; user: string }, statement: string, db = 'postgres'): Promise<string> {
    const r = await dockerExec(this.docker(), pg.container, ['psql', '-U', pg.user, '-d', db, '-v', 'ON_ERROR_STOP=1', '-Atc', statement], { timeoutMs: 600_000 })
    if (r.code !== 0) throw new SessionEnvError((r.stderr || r.stdout).trim().replace(/^ERROR:\s*/, '') || `psql exited ${r.code}`, 409)
    return r.stdout.trim()
  }

  // The project's running Postgres and Redis, from the Infra report's stacks
  async detect(project: string): Promise<Detected> {
    const report = await this.opts.report()
    if (!report) throw new SessionEnvError('Docker is not reachable', 502)
    const containers = report.stacks.filter(s => s.project === project).flatMap(s => s.containers).filter(c => c.state === 'running')
    const pgC = containers.find(c => /(^|\/)(postgres|postgis|supabase\/postgres)/.test(c.image) || /postgres/i.test(c.image))
    const rdC = containers.find(c => /(^|\/)(redis|valkey)/i.test(c.image))
    let postgres: Detected['postgres'] = null
    if (pgC) {
      const { env, ports } = await this.inspect(pgC.name)
      const user = env.POSTGRES_USER || 'postgres'
      const port = ports['5432/tcp'] ?? 0
      const list = await this.psql({ container: pgC.name, user }, 'select datname from pg_database where not datistemplate order by datname').catch(() => '')
      const databases = list.split('\n').map(s => s.trim()).filter(d => d && d !== 'postgres' && !d.startsWith('orky_tpl_'))
      postgres = { container: pgC.name, user, port, databases, defaultDb: env.POSTGRES_DB && databases.includes(env.POSTGRES_DB) ? env.POSTGRES_DB : databases[0] ?? null }
    }
    let redis: RedisTarget | null = null
    if (rdC) {
      const { ports } = await this.inspect(rdC.name)
      redis = { container: rdC.name, port: ports['6379/tcp'] ?? 0 }
    }
    return { postgres, redis, vars: DEFAULT_VARS }
  }

  // Clones the source database into the template sessions clone; Postgres refuses while anything is connected to the source
  async createTemplate(project: string): Promise<{ template: string; size: number }> {
    const cfg = this.configs()[project]
    if (!cfg?.postgres) throw new SessionEnvError('Set up Postgres for this project first')
    const tpl = templateName(project)
    const pg = cfg.postgres
    const busy = await this.psql(pg, `select count(*) from pg_stat_activity where datname = '${pg.source}' and pid <> pg_backend_pid()`)
    if (Number(busy) > 0) throw new SessionEnvError(`${busy} connection(s) are using ${pg.source}. Stop the dev server or shell using it, then try again.`, 409)
    await this.psql(pg, `drop database if exists ${sql(tpl)} with (force)`)
    await this.psql(pg, `create database ${sql(tpl)} template ${sql(pg.source)}`)
    const size = Number(await this.psql(pg, `select pg_database_size('${tpl}')`))
    return { template: tpl, size }
  }

  async templateInfo(project: string): Promise<{ template: string; exists: boolean; size: number | null }> {
    const cfg = this.configs()[project]
    const tpl = templateName(project)
    if (!cfg?.postgres) return { template: tpl, exists: false, size: null }
    const size = await this.psql(cfg.postgres, `select pg_database_size(datname) from pg_database where datname = '${tpl}'`).catch(() => '')
    return { template: tpl, exists: size !== '', size: size ? Number(size) : null }
  }

  private file(project: string, sessionDir: string): string {
    return join(this.sessionsDir, `${encodeURIComponent(project)}__${encodeURIComponent(sessionDir)}.json`)
  }

  sessions(): SessionEnv[] {
    if (!existsSync(this.sessionsDir)) return []
    const out: SessionEnv[] = []
    for (const f of readdirSync(this.sessionsDir)) {
      if (!f.endsWith('.json')) continue
      try { out.push(JSON.parse(readFileSync(join(this.sessionsDir, f), 'utf8')) as SessionEnv) } catch { /* skip a broken file */ }
    }
    return out
  }

  // What a session's terminal gets; read on every spawn, so a relaunch after a restart keeps it
  envFor(project: string, sessionDir: string): Record<string, string> | null {
    try { return (JSON.parse(readFileSync(this.file(project, sessionDir), 'utf8')) as SessionEnv).vars } catch { return null }
  }

  async provision(project: string, sessionDir: string): Promise<SessionEnv | null> {
    const cfg = this.configs()[project]
    if (!cfg?.enabled) return null
    const existing = this.sessions().find(s => s.project === project && s.sessionDir === sessionDir)
    if (existing) return existing
    const values: Record<string, string | number | null> = { db: null, 'redis.index': null }
    let db: string | null = null
    let redisIndex: number | null = null

    if (cfg.postgres) {
      const pg = cfg.postgres
      const tpl = templateName(project)
      db = dbName(project, sessionDir)
      if (!DB_RE.test(db)) throw new SessionEnvError(`Cannot name a database for ${sessionDir}`)
      const { env } = await this.inspect(pg.container)
      const there = await this.psql(pg, `select 1 from pg_database where datname = '${db}'`)
      if (!there) {
        const hasTpl = await this.psql(pg, `select 1 from pg_database where datname = '${tpl}'`)
        if (!hasTpl) throw new SessionEnvError('No base copy yet: press Make base copy on the Infra page first', 409)
        await this.psql(pg, `create database ${sql(db)} template ${sql(tpl)}`)
      }
      Object.assign(values, { 'pg.user': pg.user, 'pg.password': env.POSTGRES_PASSWORD ?? '', 'pg.port': pg.port, db })
    }
    if (cfg.redis) {
      const taken = new Set(this.sessions().filter(s => s.project === project).map(s => s.redisIndex))
      for (let i = 1; i <= MAX_REDIS_INDEX; i++) if (!taken.has(i)) { redisIndex = i; break }
      Object.assign(values, { 'redis.port': cfg.redis.port, 'redis.index': redisIndex })
    }

    const env: SessionEnv = { project, sessionDir, db, redisIndex, created: new Date().toISOString(), vars: resolveVars(cfg.vars, values) }
    mkdirSync(this.sessionsDir, { recursive: true, mode: 0o700 })
    const path = this.file(project, sessionDir)
    writeFileSync(path, JSON.stringify(env, null, 2), { mode: 0o600 })
    chmodSync(path, 0o600)
    return env
  }

  // Mark done: the session's database and its test_ twin go, its Redis index is flushed, its file deleted
  async teardown(project: string, sessionDir: string): Promise<{ dropped: string[] } | null> {
    const env = this.sessions().find(s => s.project === project && s.sessionDir === sessionDir)
    if (!env) return null
    const cfg = this.configs()[project]
    const dropped: string[] = []
    if (env.db && cfg?.postgres && DB_RE.test(env.db)) {
      for (const name of [env.db, `test_${env.db}`]) {
        await this.psql(cfg.postgres, `drop database if exists ${sql(name)} with (force)`)
        dropped.push(name)
      }
    }
    if (env.redisIndex !== null && cfg?.redis) {
      await dockerExec(this.docker(), cfg.redis.container, ['redis-cli', '-n', String(env.redisIndex), 'FLUSHDB']).catch(() => null)
    }
    rmSync(this.file(project, sessionDir), { force: true })
    return { dropped }
  }

  async sizes(project: string): Promise<Record<string, number>> {
    const cfg = this.configs()[project]
    if (!cfg?.postgres) return {}
    const rows = await this.psql(cfg.postgres, `select datname || '|' || pg_database_size(datname) from pg_database where datname like '${slug(project)}\\_%' or datname like 'test\\_${slug(project)}\\_%' or datname = '${templateName(project)}'`).catch(() => '')
    const out: Record<string, number> = {}
    for (const line of rows.split('\n')) { const [n, s] = line.split('|'); if (n && s) out[n] = Number(s) }
    return out
  }
}
