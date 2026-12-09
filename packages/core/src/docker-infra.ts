import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, sep } from 'node:path'
import type { CWProject, CWSession } from './cw-types.js'
import { DockerApiError, dockerClient, findDockerSocket, readDockerContext, useDockerContextFor, type DockerCall, type DockerSocket } from './docker-api.js'

// What /system/df answers, only the fields read here
export interface DfContainer {
  Id: string
  Names?: string[]
  Image?: string
  State?: string
  Status?: string
  Created?: number
  Labels?: Record<string, string> | null
  Mounts?: Array<{ Type?: string; Name?: string }> | null
  SizeRw?: number
}
export interface DfImage { Id: string; RepoTags?: string[] | null; Size?: number; SharedSize?: number; Containers?: number; Created?: number; Labels?: Record<string, string> | null }
export interface DfVolume { Name: string; UsageData?: { Size?: number; RefCount?: number } | null; CreatedAt?: string | null; Labels?: Record<string, string> | null }
export interface DfBuildCache { ID?: string | null; Size?: number; InUse?: boolean }
export interface SystemDf { Containers?: DfContainer[] | null; Images?: DfImage[] | null; Volumes?: DfVolume[] | null; BuildCache?: DfBuildCache[] | null; LayersSize?: number }

export type StackVerdict = 'orphan' | 'idle' | 'in-use' | 'stopped'

// compose: the compose project that made it, from its labels, when it says
export interface InfraVolume { name: string; size: number; protected: boolean; compose?: string }
export interface InfraStack {
  key: string
  name: string
  folder: string | null
  project: string | null
  session: { project: string; sessionDir: string; label: string; status: 'active' | 'done' } | null
  containers: Array<{ id: string; name: string; image: string; state: string }>
  volumes: InfraVolume[]
  running: number
  verdict: StackVerdict
  reason: string
  // open sessions whose session environment (database, Redis index) lives in this stack's containers
  holds?: string[]
  // disk a removal frees: containers' writable layers plus unprotected volumes
  reclaimable: number
}
export interface InfraImage { id: string; tags: string[]; size: number; created: number | null; compose?: string }
export interface InfraReport {
  stacks: InfraStack[]
  unusedImages: InfraImage[]
  looseVolumes: InfraVolume[]
  buildCache: { entries: number; reclaimable: number }
  // what the runtime holds on disk, by kind
  disk: { images: number; volumes: number; containers: number; buildCache: number; total: number }
  totals: { containers: number; running: number; images: number; volumes: number; reclaimable: number; suggestions: number }
}

export interface ReportContext {
  sessions: CWSession[]
  projects: Record<string, CWProject>
  protectedVolumes: string[]
  exists: (path: string) => boolean
  // container name → open sessions whose database or Redis index lives in it (session environments)
  holders?: Record<string, string[]>
}

const STATE_ORDER: Record<StackVerdict, number> = { orphan: 0, idle: 1, 'in-use': 2, stopped: 3 }

const within = (path: string, root: string) => {
  const r = root.endsWith(sep) ? root.slice(0, -1) : root
  return path === r || path.startsWith(r + sep)
}

function withCompose<T extends object>(item: T, labels?: Record<string, string> | null): T & { compose?: string } {
  const compose = labels?.['com.docker.compose.project']
  return compose ? { ...item, compose } : item
}

const containerName = (c: DfContainer) => (c.Names?.[0] ?? c.Id.slice(0, 12)).replace(/^\//, '')

function sessionLabel(s: CWSession): string {
  return s.task || (s.pr ? `PR #${s.pr}` : '') || s.sessionDir || s.type
}

// Groups the runtime's containers into stacks, matches each to CW and says what to do with it
export function buildReport(df: SystemDf, ctx: ReportContext): InfraReport {
  const containers = df.Containers ?? []
  const volumeInfo = new Map((df.Volumes ?? []).map(v => [v.Name, v]))
  const isProtected = new Set(ctx.protectedVolumes)
  const sizeOf = (name: string) => Math.max(volumeInfo.get(name)?.UsageData?.Size ?? 0, 0)

  const groups = new Map<string, { name: string; folder: string | null; items: DfContainer[] }>()
  for (const c of containers) {
    const labels = c.Labels ?? {}
    const compose = labels['com.docker.compose.project']
    const folder = labels['com.docker.compose.project.working_dir'] || labels['com.supabase.cli.workdir'] || null
    const key = compose ? `compose:${compose}` : `container:${c.Id}`
    const g = groups.get(key) ?? { name: compose || containerName(c), folder, items: [] }
    if (!g.folder && folder) g.folder = folder
    g.items.push(c)
    groups.set(key, g)
  }

  const projectEntries = Object.entries(ctx.projects).filter(([, p]) => p?.path)
  const stackVolumes = new Set<string>()
  const stacks: InfraStack[] = []
  for (const [key, g] of groups) {
    const folder = g.folder
    const session = folder
      ? ctx.sessions
          .filter(s => s.worktree && within(folder, s.worktree))
          .sort((a, b) => (a.status === b.status ? b.worktree.length - a.worktree.length : a.status === 'active' ? -1 : 1))[0] ?? null
      : null
    const project = folder
      ? projectEntries.filter(([, p]) => within(folder, p.path)).sort((a, b) => b[1].path.length - a[1].path.length)[0] ?? null
      : null
    const running = g.items.filter(c => c.State === 'running' || c.State === 'restarting').length

    const names = new Set<string>()
    for (const c of g.items) for (const m of c.Mounts ?? []) if (m.Type === 'volume' && m.Name) names.add(m.Name)
    const volumes = [...names].map(name => ({ name, size: sizeOf(name), protected: isProtected.has(name) }))
    for (const v of volumes) stackVolumes.add(v.name)

    const holds = [...new Set(g.items.flatMap(c => ctx.holders?.[containerName(c)] ?? []))]
    const held = holds.length === 1 ? `1 open session (${holds[0]})` : `${holds.length} open sessions (${holds.join(', ')})`

    let verdict: StackVerdict
    let reason: string
    // an active session is never orphaned: closing its tab in Orky leaves it active, and CW recreates a missing worktree
    if (session?.status === 'active') {
      if (running) { verdict = 'in-use'; reason = 'its session is open' }
      else { verdict = 'stopped'; reason = 'stopped, its session is still open' }
    }
    // the project's own Postgres or Redis holding open sessions' environments: those sessions live in it, from their worktrees
    else if (holds.length) {
      if (running) { verdict = 'in-use'; reason = `holds the databases of ${held}` }
      else { verdict = 'stopped'; reason = `stopped, the databases of ${held} are in it` }
    }
    // Mark done means finished, so what a done session left can go, volumes included
    else if (session?.status === 'done') { verdict = 'orphan'; reason = 'its session is done' }
    else if (folder && !ctx.exists(folder)) { verdict = 'orphan'; reason = 'its folder no longer exists' }
    // something running may hold data a person still uses, so a missing session only suggests stopping it
    else if (!running && project && folder && within(folder, `${project[1].path}${sep}.tasks`)) { verdict = 'orphan'; reason = 'no session owns its worktree' }
    else if (running && folder) { verdict = 'idle'; reason = 'running with no open session' }
    else if (running) { verdict = 'in-use'; reason = 'started outside any project' }
    else { verdict = 'stopped'; reason = folder ? 'stopped' : 'stopped, started outside any project' }

    const reclaimable = g.items.reduce((n, c) => n + Math.max(c.SizeRw ?? 0, 0), 0)
      + volumes.filter(v => !v.protected).reduce((n, v) => n + v.size, 0)
    stacks.push({
      key,
      name: g.name,
      folder,
      project: project?.[0] ?? null,
      session: session?.sessionDir ? { project: session.project, sessionDir: session.sessionDir, label: sessionLabel(session), status: session.status } : null,
      containers: g.items.map(c => ({ id: c.Id, name: containerName(c), image: c.Image ?? '', state: c.State ?? 'unknown' })),
      volumes,
      running,
      verdict,
      reason,
      ...(holds.length ? { holds } : {}),
      reclaimable,
    })
  }
  stacks.sort((a, b) => STATE_ORDER[a.verdict] - STATE_ORDER[b.verdict] || b.reclaimable - a.reclaimable || a.name.localeCompare(b.name))

  // Docker reports -1 when it did not count; only a known 0 means unused
  const unusedImages = (df.Images ?? [])
    .filter(i => i.Containers === 0)
    .map(i => withCompose({ id: i.Id, tags: (i.RepoTags ?? []).filter(t => t !== '<none>:<none>'), size: Math.max((i.Size ?? 0) - Math.max(i.SharedSize ?? 0, 0), 0), created: i.Created ?? null }, i.Labels))
    .sort((a, b) => b.size - a.size)

  const looseVolumes = (df.Volumes ?? [])
    .filter(v => v.UsageData?.RefCount === 0 && !stackVolumes.has(v.Name))
    .map(v => withCompose({ name: v.Name, size: sizeOf(v.Name), protected: isProtected.has(v.Name) }, v.Labels))
    .sort((a, b) => b.size - a.size)

  const cache = (df.BuildCache ?? []).filter(b => b.ID)
  const buildCache = { entries: cache.length, reclaimable: cache.filter(b => !b.InUse).reduce((n, b) => n + Math.max(b.Size ?? 0, 0), 0) }

  const reclaimable = stacks.filter(s => s.verdict === 'orphan').reduce((n, s) => n + s.reclaimable, 0)
    + unusedImages.reduce((n, i) => n + i.size, 0)
    + looseVolumes.filter(v => !v.protected).reduce((n, v) => n + v.size, 0)
    + buildCache.reclaimable
  const images = df.LayersSize && df.LayersSize > 0 ? df.LayersSize : (df.Images ?? []).reduce((n, i) => n + Math.max(i.Size ?? 0, 0), 0)
  const volumesSize = (df.Volumes ?? []).reduce((n, v) => n + Math.max(v.UsageData?.Size ?? 0, 0), 0)
  const containersSize = containers.reduce((n, c) => n + Math.max(c.SizeRw ?? 0, 0), 0)
  const cacheSize = cache.reduce((n, b) => n + Math.max(b.Size ?? 0, 0), 0)
  return {
    stacks,
    unusedImages,
    looseVolumes,
    buildCache,
    disk: { images, volumes: volumesSize, containers: containersSize, buildCache: cacheSize, total: images + volumesSize + containersSize + cacheSize },
    totals: {
      containers: containers.length,
      running: containers.filter(c => c.State === 'running').length,
      images: (df.Images ?? []).length,
      volumes: (df.Volumes ?? []).length,
      reclaimable,
      suggestions: stacks.filter(s => s.verdict === 'orphan' || s.verdict === 'idle').length,
    },
  }
}

export interface InfraSettings { protectedVolumes: string[]; warnBytes: number }
export const DEFAULT_WARN_BYTES = 20 * 1024 ** 3
const VOLUME_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,254}$/

export function checkSettings(input: unknown): { settings?: InfraSettings; error?: string } {
  if (!input || typeof input !== 'object') return { error: 'settings must be an object' }
  const { protectedVolumes, warnBytes } = input as Record<string, unknown>
  if (!Array.isArray(protectedVolumes) || protectedVolumes.length > 500 || !protectedVolumes.every(v => typeof v === 'string' && VOLUME_NAME_RE.test(v))) {
    return { error: 'protectedVolumes must be a list of volume names' }
  }
  if (typeof warnBytes !== 'number' || !Number.isFinite(warnBytes) || warnBytes < 0) return { error: 'warnBytes must be a positive number' }
  return { settings: { protectedVolumes: [...new Set(protectedVolumes as string[])], warnBytes } }
}

export interface RuntimeInfo { cpus: number | null; memory: number | null; version: string | null }

// Where the docker CLI on this Mac points, against the runtime Infra reads: a mismatch sends commands typed outside Orky elsewhere
export interface CliContext { current: string; host: string | null; matches: boolean; fixable: boolean }

export interface InfraStatus {
  cli?: CliContext
  runtime: DockerSocket['runtime'] | null
  info: RuntimeInfo | null
  socket: string | null
  reachable: boolean
  error?: string
  warnBytes: number
  report: InfraReport | null
  readAt: number
}

export interface ActionResult { target: string; ok: boolean; error?: string }

export interface InfraOptions {
  settingsFile: string
  socket?: DockerSocket | null
  call?: DockerCall
  sessions: () => CWSession[]
  projects: () => Record<string, CWProject>
  exists?: (path: string) => boolean
  cacheMs?: number
  now?: () => number
  // container name → open sessions whose session environment lives in it
  holders?: () => Record<string, string[]>
  readContext?: () => { current: string; host: string | null; contexts: Array<{ name: string; host: string }> }
  useContext?: (socketPath: string) => string
}

export class InfraError extends Error {
  constructor(message: string, readonly status: 400 | 409 | 503) {
    super(message)
  }
}

export class Infra {
  private readonly socket: DockerSocket | null
  private readonly call: DockerCall | null
  private cached: InfraStatus | null = null
  private reading: Promise<InfraStatus> | null = null

  constructor(private readonly opts: InfraOptions) {
    this.socket = opts.socket === undefined ? findDockerSocket() : opts.socket
    this.call = opts.call ?? (this.socket ? dockerClient(this.socket.path) : null)
  }

  // the Engine API client, for features that act inside containers (session environments)
  docker(): DockerCall | null {
    return this.call
  }

  socketPath(): string | null {
    return this.socket?.path ?? null
  }

  cliContext(): CliContext | undefined {
    if (!this.socket) return undefined
    const ctx = (this.opts.readContext ?? readDockerContext)()
    const want = `unix://${this.socket.path}`
    return { current: ctx.current, host: ctx.host, matches: ctx.host === want, fixable: ctx.contexts.some(c => c.host === want) }
  }

  // Points the docker CLI at the runtime Infra reads (docker context use)
  useContext(): { context: string } {
    if (!this.socket) throw new InfraError('No Docker socket found', 503)
    const context = (this.opts.useContext ?? useDockerContextFor)(this.socket.path)
    this.cached = null
    return { context }
  }

  settings(): InfraSettings {
    try {
      const { settings } = checkSettings(JSON.parse(readFileSync(this.opts.settingsFile, 'utf8')))
      if (settings) return settings
    } catch { /* missing or broken: defaults */ }
    return { protectedVolumes: [], warnBytes: DEFAULT_WARN_BYTES }
  }

  saveSettings(input: unknown): InfraSettings {
    const { settings, error } = checkSettings(input)
    if (!settings) throw new InfraError(error ?? 'invalid settings', 400)
    mkdirSync(dirname(this.opts.settingsFile), { recursive: true })
    writeFileSync(this.opts.settingsFile, JSON.stringify(settings, null, 2))
    this.cached = null
    return settings
  }

  async status(fresh = false): Promise<InfraStatus> {
    const now = this.opts.now ?? Date.now
    if (!fresh && this.cached && now() - this.cached.readAt < (this.opts.cacheMs ?? 30_000)) return this.cached
    this.reading ??= this.read().finally(() => { this.reading = null })
    return this.reading
  }

  private async read(): Promise<InfraStatus> {
    const now = (this.opts.now ?? Date.now)()
    const settings = this.settings()
    const base = { cli: this.cliContext(), runtime: this.socket?.runtime ?? null, info: null as RuntimeInfo | null, socket: this.socket?.path ?? null, warnBytes: settings.warnBytes, readAt: now }
    if (!this.call) {
      this.cached = { ...base, reachable: false, error: 'No Docker socket found: install Kiri, or set FORGE_DOCKER_SOCKET', report: null }
      return this.cached
    }
    try {
      const [df, listed, info] = await Promise.all([
        this.call({ path: '/system/df' }) as Promise<SystemDf>,
        this.call({ path: '/containers/json', query: { all: '1' } }).catch(() => []) as Promise<DfContainer[]>,
        this.call({ path: '/info' }).catch(() => null) as Promise<{ NCPU?: number; MemTotal?: number; ServerVersion?: string } | null>,
      ])
      base.info = info ? { cpus: info.NCPU ?? null, memory: info.MemTotal ?? null, version: info.ServerVersion ?? null } : null
      // some runtimes (Kiri) leave Mounts out of /system/df; /containers/json has them
      const byId = new Map((Array.isArray(listed) ? listed : []).map(c => [c.Id, c]))
      df.Containers = (df.Containers ?? []).map(c => {
        const l = byId.get(c.Id)
        return l ? { ...c, Mounts: c.Mounts?.length ? c.Mounts : l.Mounts, Labels: c.Labels ?? l.Labels } : c
      })
      const report = buildReport(df, {
        sessions: this.opts.sessions(),
        projects: this.opts.projects(),
        protectedVolumes: settings.protectedVolumes,
        exists: this.opts.exists ?? existsSync,
        holders: this.opts.holders?.() ?? {},
      })
      this.cached = { ...base, reachable: true, report }
    } catch (err) {
      this.cached = { ...base, reachable: false, error: err instanceof Error ? err.message : String(err), report: null }
    }
    return this.cached
  }

  // Acts only on what the last reading listed, so a page left open cannot touch something new
  private async known(): Promise<{ containers: Set<string>; volumes: Map<string, InfraVolume>; images: Set<string>; report: InfraReport }> {
    const status = await this.status()
    if (!status.report) throw new InfraError(status.error ?? 'Docker is not reachable', 503)
    const r = status.report
    const volumes = new Map<string, InfraVolume>()
    for (const v of [...r.stacks.flatMap(s => s.volumes), ...r.looseVolumes]) volumes.set(v.name, v)
    return {
      containers: new Set(r.stacks.flatMap(s => s.containers.map(c => c.id))),
      volumes,
      images: new Set(r.unusedImages.map(i => i.id)),
      report: r,
    }
  }

  private async each(targets: string[], run: (t: string) => Promise<unknown>): Promise<ActionResult[]> {
    const out: ActionResult[] = []
    for (const target of targets) {
      try { await run(target); out.push({ target, ok: true }) }
      catch (err) { out.push({ target, ok: false, error: err instanceof DockerApiError || err instanceof Error ? err.message : String(err) }) }
    }
    return out
  }

  async stop(containers: string[]): Promise<ActionResult[]> {
    const known = await this.known()
    const unknown = containers.filter(id => !known.containers.has(id))
    if (unknown.length) throw new InfraError(`not in the last reading: ${unknown.slice(0, 3).join(', ')}`, 409)
    const results = await this.each(containers, id => this.call!({ method: 'POST', path: `/containers/${encodeURIComponent(id)}/stop`, query: { t: '10' } }))
    this.cached = null
    return results
  }

  async remove(input: { containers?: string[]; volumes?: string[]; images?: string[] }): Promise<{ results: ActionResult[]; skipped: string[] }> {
    const known = await this.known()
    const containers = input.containers ?? []
    const volumes = input.volumes ?? []
    const images = input.images ?? []
    const unknown = [
      ...containers.filter(id => !known.containers.has(id)),
      ...volumes.filter(v => !known.volumes.has(v)),
      ...images.filter(i => !known.images.has(i)),
    ]
    if (unknown.length) throw new InfraError(`not in the last reading: ${unknown.slice(0, 3).join(', ')}`, 409)
    const isProtected = new Set(this.settings().protectedVolumes)
    const skipped = volumes.filter(v => isProtected.has(v))
    const results = [
      // containers first, so their volumes are free to go; v=1 takes anonymous volumes with them
      ...await this.each(containers, id => this.call!({ method: 'DELETE', path: `/containers/${encodeURIComponent(id)}`, query: { force: '1', v: '1' } })),
      ...await this.each(volumes.filter(v => !isProtected.has(v)), v => this.call!({ method: 'DELETE', path: `/volumes/${encodeURIComponent(v)}` })),
      // never forced: Docker refuses an image a container still uses
      ...await this.each(images, i => this.call!({ method: 'DELETE', path: `/images/${encodeURIComponent(i)}` })),
    ]
    this.cached = null
    return { results, skipped }
  }

  async pruneBuildCache(): Promise<{ reclaimed: number }> {
    if (!this.call) throw new InfraError('Docker is not reachable', 503)
    const out = await this.call({ method: 'POST', path: '/build/prune', timeoutMs: 300_000 }) as { SpaceReclaimed?: number } | null
    this.cached = null
    return { reclaimed: out?.SpaceReclaimed ?? 0 }
  }
}
