import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import type { CWProject } from './cw-types.js'
import { DockerApiError, dockerExec, type DockerCall } from './docker-api.js'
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
  // when the base copy was last made, and how many days it may age before it is made again on its own
  copiedAt?: string
  refreshDays?: number
}

export const DEFAULT_REFRESH_DAYS = 7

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
  constructor(message: string, readonly status: 400 | 404 | 409 | 502 | 504 = 400) {
    super(message)
  }
}

export interface TemplateInfo {
  template: string
  exists: boolean | null
  size: number | null
  postgres?: 'running' | 'stopped' | 'gone'
  error?: string
}

const shortError = (err: unknown): string => (err instanceof Error ? err.message : String(err)).split('\n')[0].slice(0, 160)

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
      ...(typeof c.copiedAt === 'string' && !Number.isNaN(Date.parse(c.copiedAt)) ? { copiedAt: c.copiedAt } : {}),
      ...(typeof c.refreshDays === 'number' && c.refreshDays >= 0 && c.refreshDays <= 365 ? { refreshDays: c.refreshDays } : {}),
    },
  }
}

// The variables a project's own .env files name, read for their names only (values are never kept), mapped to pieces
const ENV_FILES = ['.env.example', '.env.sample', '.env.template', '.env.local.example', '.env.dist', '.env']
const PIECE_FOR: Array<[RegExp, string]> = [
  [/^(DATABASE_URL|DB_URL|POSTGRES_URL|POSTGRESQL_URL|PG_URL)$/, 'postgres://{pg.user}:{pg.password}@localhost:{pg.port}/{db}'],
  [/^(DB_NAME|DATABASE_NAME|POSTGRES_DB|PGDATABASE|DB_DATABASE)$/, '{db}'],
  [/^(DB_USER|DB_USERNAME|DATABASE_USER|POSTGRES_USER|PGUSER)$/, '{pg.user}'],
  [/^(DB_PASSWORD|DB_PASS|DATABASE_PASSWORD|POSTGRES_PASSWORD|PGPASSWORD)$/, '{pg.password}'],
  [/^(DB_PORT|DATABASE_PORT|POSTGRES_PORT|PGPORT)$/, '{pg.port}'],
  [/^(DB_HOST|DATABASE_HOST|POSTGRES_HOST|PGHOST)$/, 'localhost'],
  [/^(REDIS_URL|CACHE_URL|CELERY_BROKER_URL|CELERY_RESULT_BACKEND|BROKER_URL|RQ_REDIS_URL)$/, 'redis://localhost:{redis.port}/{redis.index}'],
  [/^(REDIS_DB|REDIS_DATABASE)$/, '{redis.index}'],
  [/^(REDIS_PORT)$/, '{redis.port}'],
  [/^(REDIS_HOST)$/, 'localhost'],
]

export function envNames(text: string): string[] {
  const names: string[] = []
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*(?:export\s+)?([A-Z_][A-Z0-9_]*)\s*=/)
    if (m && !names.includes(m[1])) names.push(m[1])
  }
  return names
}

export function suggestVars(names: string[], has: { redis: boolean }): Record<string, string> {
  const out: Record<string, string> = {}
  for (const name of names) {
    const hit = PIECE_FOR.find(([re]) => re.test(name))
    if (!hit) continue
    if (!has.redis && hit[1].includes('{redis')) continue
    out[name] = hit[1]
  }
  if (Object.keys(out).some(k => !k.startsWith('REDIS') && !/BROKER|CACHE|CELERY|RQ_/.test(k))) return out
  // nothing the app names for Postgres: the common DATABASE_URL, plus REDIS_URL when there is a Redis
  return { DATABASE_URL: DEFAULT_VARS.DATABASE_URL, ...(has.redis ? { REDIS_URL: DEFAULT_VARS.REDIS_URL } : {}), ...out }
}

// Container name → open sessions whose environment lives in it: a project's Postgres and Redis hold every open session's
// database and index, so the Infra page must not call them idle (their sessions run from worktrees, not the project's folder)
export function envHolders(envs: SessionEnv[], configs: Record<string, EnvConfig>, open: Array<{ project: string; sessionDir: string; label: string }>): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  const add = (container: string | undefined, label: string) => {
    if (!container) return
    const list = out[container] ?? (out[container] = [])
    if (!list.includes(label)) list.push(label)
  }
  for (const e of envs) {
    const s = open.find(o => o.project === e.project && o.sessionDir === e.sessionDir)
    const cfg = configs[e.project]
    if (!s || !cfg) continue
    if (e.db) add(cfg.postgres?.container, s.label)
    if (e.redisIndex !== null) add(cfg.redis?.container, s.label)
  }
  return out
}

export function readEnvNames(projectPath: string): { names: string[]; files: string[] } {
  const names: string[] = []
  const files: string[] = []
  for (const f of ENV_FILES) {
    try {
      const text = readFileSync(join(projectPath, f), 'utf8')
      files.push(f)
      for (const n of envNames(text)) if (!names.includes(n)) names.push(n)
    } catch { /* missing */ }
  }
  return { names, files }
}

const COMPOSE_FILES = ['docker-compose.yml', 'docker-compose.yaml', 'compose.yml', 'compose.yaml', 'docker-compose.local.yml', 'docker-compose.local.yaml', 'docker-compose.dev.yml', 'docker-compose.dev.yaml']

// The first compose file of the project that runs a Postgres image, with the Postgres service and, when there is one, the Redis service
export function composeWithPostgres(projectPath: string): { file: string; service: string | null; redis?: string } | null {
  for (const f of COMPOSE_FILES) {
    let text: string
    try { text = readFileSync(join(projectPath, f), 'utf8') } catch { continue }
    const lines = text.split('\n')
    const indent = (l: string) => l.length - l.trimStart().length
    const owner = (at: number): string | null => {
      for (let i = at - 1; i >= 0; i--) {
        const l = lines[i]
        if (l.trim() && indent(l) < indent(lines[at]) && /^\s*[\w.-]+:\s*$/.test(l)) return l.trim().replace(/:$/, '')
      }
      return null
    }
    const pg = lines.findIndex(l => /^\s*image:\s*["']?[\w./-]*(postgres|postgis)[\w.:-]*/i.test(l))
    if (pg < 0) continue
    const rd = lines.findIndex(l => /^\s*image:\s*["']?[\w./-]*(redis|valkey)[\w.:-]*/i.test(l))
    const redis = rd >= 0 ? owner(rd) : null
    return { file: f, service: owner(pg), ...(redis ? { redis } : {}) }
  }
  return null
}

export type ComposeUp = (cwd: string, file: string, services: string[]) => Promise<{ code: number; output: string }>

// docker compose up -d on the runtime Orky reads (DOCKER_HOST set to its socket), as the project's own folder would run it
export function composeUpWith(socketPath: () => string | null): ComposeUp {
  return (cwd, file, services) => new Promise((resolve) => {
    const socket = socketPath()
    const env = { ...process.env, ...(socket ? { DOCKER_HOST: `unix://${socket}` } : {}) }
    const child = spawn('docker', ['compose', '-f', file, 'up', '-d', ...services], { cwd, env })
    let output = ''
    const keep = (b: Buffer) => { output = (output + b.toString()).slice(-4000) }
    child.stdout.on('data', keep)
    child.stderr.on('data', keep)
    const timer = setTimeout(() => child.kill('SIGTERM'), 300_000)
    child.on('error', (err) => { clearTimeout(timer); resolve({ code: -1, output: err.message }) })
    child.on('close', (code) => { clearTimeout(timer); resolve({ code: code ?? -1, output }) })
  })
}

export type ProjectEnvState = 'on' | 'off' | 'ready' | 'stopped' | 'compose' | 'none'
export interface ProjectEnvStatus {
  project: string
  state: ProjectEnvState
  // for a configured project: whether its saved Postgres container runs right now
  running?: boolean
  // the Postgres container found in the project's stacks, running or not
  postgres: { container: string; running: boolean } | null
  // a compose file with a Postgres service nothing has started yet
  compose: { file: string; service: string | null; redis?: string } | null
}

const sql = (s: string) => `"${s}"`

const ORDER: Record<ProjectEnvState, number> = { on: 0, off: 1, ready: 2, stopped: 3, compose: 4, none: 5 }

export interface SessionEnvsOptions {
  dataDir: string
  call: () => DockerCall | null
  report: (fresh?: boolean) => Promise<InfraReport | null>
  projects?: () => Record<string, CWProject>
  now?: () => number
  composeUp?: ComposeUp
  // how long Turn on waits for a Postgres it started to take connections
  waitMs?: number
}

const isPostgresImage = (image: string) => /postgres|postgis/i.test(image)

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
  async detect(project: string, fresh = false): Promise<Detected> {
    const report = await this.opts.report(fresh)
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
    await this.ensurePostgres(project)
    const tpl = templateName(project)
    const pg = cfg.postgres
    const busy = await this.psql(pg, `select count(*) from pg_stat_activity where datname = '${pg.source}' and pid <> pg_backend_pid()`)
    if (Number(busy) > 0) throw new SessionEnvError(`${busy} connection(s) are using ${pg.source}. Stop the dev server or shell using it, then try again.`, 409)
    await this.psql(pg, `drop database if exists ${sql(tpl)} with (force)`)
    await this.psql(pg, `create database ${sql(tpl)} template ${sql(pg.source)}`)
    const size = Number(await this.psql(pg, `select pg_database_size('${tpl}')`))
    this.saveConfig(project, { ...this.configs()[project], copiedAt: new Date((this.opts.now ?? Date.now)()).toISOString() })
    return { template: tpl, size }
  }

  // Every CW project and whether it can get session environments, and what is missing when it cannot
  async overview(): Promise<ProjectEnvStatus[]> {
    // read fresh: a Postgres started a moment ago must not show as stopped
    const report = await this.opts.report(true)
    const configs = this.configs()
    const projects = this.opts.projects?.() ?? {}
    return Object.entries(projects).map(([project, p]) => {
      const pg = report?.stacks.filter(s => s.project === project).flatMap(s => s.containers).filter(c => isPostgresImage(c.image))
        .sort((a, b) => Number(b.state === 'running') - Number(a.state === 'running'))[0]
      const postgres = pg ? { container: pg.name, running: pg.state === 'running' } : null
      const compose = postgres ? null : (p?.path ? composeWithPostgres(p.path) : null)
      const cfg = configs[project]
      const state: ProjectEnvState = cfg ? (cfg.enabled ? 'on' : 'off') : postgres?.running ? 'ready' : postgres ? 'stopped' : compose ? 'compose' : 'none'
      const running = cfg?.postgres ? report?.stacks.flatMap(s => s.containers).some(c => c.name === cfg.postgres!.container && c.state === 'running') ?? false : undefined
      return { project, state, postgres, compose, ...(running !== undefined ? { running } : {}) }
    }).sort((a, b) => ORDER[a.state] - ORDER[b.state] || a.project.localeCompare(b.project))
  }

  // Starts a project's Postgres (and its Redis): the stopped containers its stacks hold, or its compose file's services
  async startPostgres(project: string): Promise<{ started: string[] }> {
    const report = await this.opts.report(true)
    const containers = report?.stacks.filter(s => s.project === project).flatMap(s => s.containers) ?? []
    if (containers.some(c => c.state === 'running' && isPostgresImage(c.image))) return { started: [] }
    const targets = containers.filter(c => c.state !== 'running' && (isPostgresImage(c.image) || /redis|valkey/i.test(c.image)))
    if (targets.some(c => isPostgresImage(c.image))) {
      for (const c of targets) await this.docker()({ method: 'POST', path: `/containers/${encodeURIComponent(c.id)}/start` })
      return { started: targets.map(c => c.name) }
    }
    const path = this.opts.projects?.()[project]?.path
    const compose = path ? composeWithPostgres(path) : null
    if (!path || !compose?.service) throw new SessionEnvError(`${project} has no Postgres in Docker to start`, 404)
    const services = [compose.service, ...(compose.redis ? [compose.redis] : [])]
    const up = this.opts.composeUp ?? composeUpWith(() => null)
    const r = await up(path, compose.file, services)
    if (r.code !== 0) throw new SessionEnvError(`docker compose up failed: ${r.output.trim().split('\n').slice(-3).join(' ') || `exit ${r.code}`}`, 502)
    return { started: services }
  }

  // Waits until the project's Postgres runs and takes connections
  // A configured project's own Postgres (and Redis) are started when stopped, then waited for: a copy or a session needs them
  async ensurePostgres(project: string): Promise<{ started: string[] }> {
    const cfg = this.configs()[project]
    if (!cfg?.postgres) return { started: [] }
    const names = [cfg.postgres.container, ...(cfg.redis ? [cfg.redis.container] : [])]
    const started: string[] = []
    for (const name of names) {
      const running = await this.inspect(name).then(i => i.running, () => null)
      if (running === false) { await this.docker()({ method: 'POST', path: `/containers/${encodeURIComponent(name)}/start` }); started.push(name) }
      else if (running === null && name === cfg.postgres.container) throw new SessionEnvError(`${name} no longer exists: press Turn on again in Infra`, 404)
    }
    if (started.includes(cfg.postgres.container)) await this.waitForContainer(cfg.postgres.container, project)
    return { started }
  }

  private async waitForContainer(name: string, project: string): Promise<void> {
    const until = (this.opts.now ?? Date.now)() + (this.opts.waitMs ?? 60_000)
    while ((this.opts.now ?? Date.now)() < until) {
      const r = await dockerExec(this.docker(), name, ['pg_isready', '-q']).catch(() => ({ code: -1 }))
      if (r.code === 0) return
      await new Promise(res => setTimeout(res, 1000))
    }
    throw new SessionEnvError(`${project}'s Postgres is not ready yet`, 504)
  }

  private async waitForPostgres(project: string): Promise<void> {
    const until = (this.opts.now ?? Date.now)() + (this.opts.waitMs ?? 60_000)
    let last = 'it did not start'
    while ((this.opts.now ?? Date.now)() < until) {
      const report = await this.opts.report(true)
      const pg = report?.stacks.filter(s => s.project === project).flatMap(s => s.containers).find(c => c.state === 'running' && isPostgresImage(c.image))
      if (pg) {
        const r = await dockerExec(this.docker(), pg.name, ['pg_isready', '-q']).catch((e: Error) => ({ code: -1, stdout: '', stderr: e.message }))
        if (r.code === 0) return
        last = 'it does not take connections yet'
      }
      await new Promise(res => setTimeout(res, 1000))
    }
    throw new SessionEnvError(`${project}'s Postgres is not ready: ${last}`, 504)
  }

  // One click: detect, pick the container's own database, name the variables the repo uses, make the base copy, switch on
  async turnOn(project: string): Promise<{ config: EnvConfig; copy: { template: string; size: number } | null; error?: string; files: string[] }> {
    // a stopped container or a compose service nobody started is started first
    const started = await this.startPostgres(project)
    if (started.started.length) await this.waitForPostgres(project)
    const found = await this.detect(project, true)
    if (!found.postgres) throw new SessionEnvError(`${project} has no running Postgres in Docker`, 409)
    const source = found.postgres.defaultDb ?? found.postgres.databases[0]
    if (!source) throw new SessionEnvError(`${found.postgres.container} has no database to copy yet`, 409)
    const path = this.opts.projects?.()[project]?.path
    const { names, files } = path ? readEnvNames(path) : { names: [], files: [] }
    const existing = this.configs()[project]
    const config = this.saveConfig(project, {
      enabled: false,
      postgres: { container: found.postgres.container, user: found.postgres.user, port: found.postgres.port, source },
      ...(found.redis ? { redis: found.redis } : {}),
      vars: existing?.vars ?? suggestVars(names, { redis: !!found.redis }),
      ...(existing?.refreshDays !== undefined ? { refreshDays: existing.refreshDays } : {}),
    })
    try {
      const copy = await this.createTemplate(project)
      return { config: this.saveConfig(project, { ...this.configs()[project], enabled: true }), copy, files }
    } catch (err) {
      // the setup stays, switched off, so the person can make the copy once nothing uses the database
      return { config, copy: null, error: err instanceof Error ? err.message : String(err), files }
    }
  }

  // Makes again each switched-on project's base copy older than its refreshDays, skipping any whose source is in use
  async refreshStale(): Promise<Array<{ project: string; refreshed: boolean; reason?: string }>> {
    const now = (this.opts.now ?? Date.now)()
    const out: Array<{ project: string; refreshed: boolean; reason?: string }> = []
    for (const [project, cfg] of Object.entries(this.configs())) {
      if (!cfg.enabled || !cfg.postgres) continue
      const days = cfg.refreshDays ?? DEFAULT_REFRESH_DAYS
      if (days === 0) continue
      const age = cfg.copiedAt ? now - Date.parse(cfg.copiedAt) : Infinity
      if (age < days * 86_400_000) continue
      try { await this.createTemplate(project); out.push({ project, refreshed: true }) }
      catch (err) { out.push({ project, refreshed: false, reason: err instanceof Error ? err.message : String(err) }) }
    }
    return out
  }

  // The base copy and the state of the Postgres that holds it. exists is null when it cannot be read: the container is
  // stopped (the copy is likely there and Postgres starts when needed), gone (Turn on again), or psql failed (error says why)
  async templateInfo(project: string): Promise<TemplateInfo> {
    const cfg = this.configs()[project]
    const tpl = templateName(project)
    if (!cfg?.postgres) return { template: tpl, exists: false, size: null }
    let running: boolean
    try { running = (await this.inspect(cfg.postgres.container)).running }
    catch (err) {
      if (err instanceof DockerApiError && err.status === 404) return { template: tpl, exists: null, size: null, postgres: 'gone' }
      return { template: tpl, exists: null, size: null, error: shortError(err) }
    }
    if (!running) return { template: tpl, exists: null, size: null, postgres: 'stopped' }
    try {
      const size = await this.psql(cfg.postgres, `select pg_database_size(datname) from pg_database where datname = '${tpl}'`)
      return { template: tpl, exists: size !== '', size: size ? Number(size) : null, postgres: 'running' }
    } catch (err) {
      return { template: tpl, exists: null, size: null, postgres: 'running', error: shortError(err) }
    }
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
    await this.ensurePostgres(project)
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
