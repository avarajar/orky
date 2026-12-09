import type { InfraReport, InfraStack, InfraStatus, StackVerdict } from '@forge-dev/core'

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.min(Math.floor(Math.log(n) / Math.log(1024)), units.length - 1)
  const v = n / 1024 ** i
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`
}

export const VERDICT: Record<StackVerdict, { label: string; token: string; hint: string }> = {
  orphan: { label: 'Orphaned', token: '--state-err', hint: 'Nothing needs it any more. Removing it frees the disk its containers and volumes hold.' },
  idle: { label: 'Idle', token: '--state-wait', hint: 'Running with no open session. Stopping it frees memory and keeps its data.' },
  'in-use': { label: 'In use', token: '--state-work', hint: 'An open session or something started by hand uses it.' },
  stopped: { label: 'Stopped', token: '--ink-3', hint: 'Stopped, and its folder still belongs to a project or session.' },
}

export interface RemovePlan {
  title: string
  containers: string[]
  volumes: string[]
  images: string[]
  // what the confirmation lists, with sizes
  lines: Array<{ label: string; size?: number; kept?: boolean }>
  size: number
  // volumes kept unless the person ticks them in the confirmation
  optionalVolumes?: Array<{ name: string; size: number }>
  // said above the list when the removal cuts open sessions off their databases
  warning?: string
}

// What stopping or removing a stack does to the open sessions whose session environment lives in it
export function heldWarning(stack: InfraStack, action: 'stop' | 'remove'): string | undefined {
  const holds = stack.holds ?? []
  if (!holds.length) return undefined
  const who = holds.length === 1 ? `Session ${holds[0]} keeps` : `Sessions ${holds.join(', ')} keep`
  if (action === 'stop') return `${who} their database and Redis here. While it is stopped, their tests, migrations and servers cannot connect. Nothing is lost: it comes back with docker compose up, or when a new session of the project starts.`
  // without a volume the data lives in the containers' own layer, so removing them is removing the databases
  if (!stack.volumes.length) return `${who} their database and Redis here, inside the containers themselves (no volume). Removing them deletes those sessions' databases and the base copy for good.`
  return `${who} their database and Redis here. The volumes stay, so their data is kept, but Session environments cannot find the containers and new sessions get no database until you Turn on again. Its volumes cannot be removed from here while those sessions are open.`
}

// A stack's removal. An orphan (its session done, its folder gone) goes whole, protected volumes kept.
// Any other stack loses only its containers: its volumes hold data a session may want again, so each is a choice.
export function stackPlan(stack: InfraStack): RemovePlan {
  const containerSize = stack.reclaimable - stack.volumes.filter(v => !v.protected).reduce((n, v) => n + v.size, 0)
  if (stack.verdict !== 'orphan') {
    const optional = stack.volumes.filter(v => !v.protected)
    return {
      title: `Remove ${stack.name}'s containers`,
      containers: stack.containers.map(c => c.id),
      volumes: [],
      images: [],
      lines: [
        ...stack.containers.map(c => ({ label: `container ${c.name}` })),
        ...stack.volumes.filter(v => v.protected).map(v => ({ label: `volume ${v.name}`, size: v.size, kept: true })),
      ],
      size: Math.max(containerSize, 0),
      // a stack holding open sessions' environments never offers its volumes: ticking one would delete their databases
      optionalVolumes: stack.holds?.length ? [] : optional.map(v => ({ name: v.name, size: v.size })),
      ...(stack.holds?.length ? { warning: heldWarning(stack, 'remove') } : {}),
    }
  }
  const volumes = stack.volumes.filter(v => !v.protected)
  return {
    title: `Remove ${stack.name}`,
    containers: stack.containers.map(c => c.id),
    volumes: volumes.map(v => v.name),
    images: [],
    lines: [
      ...stack.containers.map(c => ({ label: `container ${c.name}` })),
      ...stack.volumes.map(v => ({ label: `volume ${v.name}`, size: v.size, kept: v.protected })),
    ],
    size: stack.reclaimable,
  }
}

// Every orphaned stack at once
export function orphansPlan(report: InfraReport): RemovePlan | null {
  const orphans = report.stacks.filter(s => s.verdict === 'orphan')
  if (orphans.length === 0) return null
  const plans = orphans.map(stackPlan)
  return {
    title: `Remove ${orphans.length} orphaned ${orphans.length === 1 ? 'stack' : 'stacks'}`,
    containers: plans.flatMap(p => p.containers),
    volumes: plans.flatMap(p => p.volumes),
    images: [],
    lines: orphans.map(s => ({ label: `${s.name} (${s.containers.length} ${s.containers.length === 1 ? 'container' : 'containers'}, ${s.volumes.length} ${s.volumes.length === 1 ? 'volume' : 'volumes'})`, size: s.reclaimable })),
    size: plans.reduce((n, p) => n + p.size, 0),
  }
}

export function imagesPlan(report: InfraReport): RemovePlan | null {
  if (report.unusedImages.length === 0) return null
  return {
    title: `Remove ${report.unusedImages.length} unused ${report.unusedImages.length === 1 ? 'image' : 'images'}`,
    containers: [],
    volumes: [],
    images: report.unusedImages.map(i => i.id),
    lines: report.unusedImages.map(i => ({ label: i.tags[0] ?? i.id.replace(/^sha256:/, '').slice(0, 12), size: i.size })),
    size: report.unusedImages.reduce((n, i) => n + i.size, 0),
  }
}

export function looseVolumesPlan(report: InfraReport): RemovePlan | null {
  const free = report.looseVolumes.filter(v => !v.protected)
  if (free.length === 0) return null
  return {
    title: `Remove ${free.length} loose ${free.length === 1 ? 'volume' : 'volumes'}`,
    containers: [],
    volumes: free.map(v => v.name),
    images: [],
    lines: free.map(v => ({ label: v.name, size: v.size })),
    size: free.reduce((n, v) => n + v.size, 0),
  }
}

// The sidebar's count: stacks to stop or remove; warm once the reclaimable total passes the threshold
export function infraBadge(status: InfraStatus | null): { count: number; warm: boolean } | null {
  if (!status?.report) return null
  const { suggestions, reclaimable } = status.report.totals
  if (suggestions === 0 && reclaimable < status.warnBytes) return null
  return { count: suggestions, warm: reclaimable >= status.warnBytes }
}

// One colour per meaning across the page: red can go, amber is idle (stop first), green is in use, grey stopped
export const CAN_GO = '--state-err'

export type CleanupStep =
  | { kind: 'orphan'; stack: InfraStack; frees: number }
  | { kind: 'idle'; stack: InfraStack; frees: 0 }
  | { kind: 'images'; frees: number; count: number }
  | { kind: 'volumes'; frees: number; count: number; kept: number }
  | { kind: 'cache'; frees: number; entries: number }

// What to do, most urgent first: orphaned stacks, idle ones, then what nothing uses
export function cleanupSteps(report: InfraReport): CleanupStep[] {
  const steps: CleanupStep[] = []
  for (const s of report.stacks) if (s.verdict === 'orphan') steps.push({ kind: 'orphan', stack: s, frees: s.reclaimable })
  for (const s of report.stacks) if (s.verdict === 'idle') steps.push({ kind: 'idle', stack: s, frees: 0 })
  if (report.unusedImages.length) steps.push({ kind: 'images', frees: report.unusedImages.reduce((n, i) => n + i.size, 0), count: report.unusedImages.length })
  const free = report.looseVolumes.filter(v => !v.protected)
  if (free.length) steps.push({ kind: 'volumes', frees: free.reduce((n, v) => n + v.size, 0), count: free.length, kept: report.looseVolumes.length - free.length })
  if (report.buildCache.reclaimable > 0) steps.push({ kind: 'cache', frees: report.buildCache.reclaimable, entries: report.buildCache.entries })
  return steps
}

const NUMBER_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten']
const countWord = (n: number) => NUMBER_WORDS[n] ?? String(n)

// The page's one sentence: what needs the person and what clearing frees
export function headline(report: InfraReport): { lead: string; amount: string | null } {
  const need = report.totals.suggestions
  const frees = report.totals.reclaimable
  if (need === 0 && frees === 0) return { lead: 'Nothing to clear. Every stack belongs to something in use.', amount: null }
  const who = need === 0 ? 'No stack needs you.' : `${countWord(need)} ${need === 1 ? 'stack needs' : 'stacks need'} you.`
  if (frees === 0) return { lead: who, amount: null }
  return { lead: `${who} Clearing what nothing uses frees`, amount: formatBytes(frees) }
}

export interface MeterSegment { key: string; label: string; size: number; token: string; canGo: boolean }

// The disk as kept (in use, idle) then what can go (orphans, images, volumes, cache)
export function diskSegments(report: InfraReport): MeterSegment[] {
  const held = (v: string) => report.stacks.filter(s => s.verdict === v).reduce((n, s) => n + s.reclaimable, 0)
  const free = report.looseVolumes.filter(v => !v.protected)
  return [
    { key: 'in-use', label: 'In use', size: held('in-use') + held('stopped'), token: '--state-work', canGo: false },
    { key: 'idle', label: 'Idle, kept on Stop', size: held('idle'), token: '--state-wait', canGo: false },
    { key: 'orphans', label: 'Orphans', size: held('orphan'), token: CAN_GO, canGo: true },
    { key: 'images', label: 'Images', size: report.unusedImages.reduce((n, i) => n + i.size, 0), token: CAN_GO, canGo: true },
    { key: 'volumes', label: 'Volumes', size: free.reduce((n, v) => n + v.size, 0), token: CAN_GO, canGo: true },
    { key: 'cache', label: 'Build cache', size: report.buildCache.reclaimable, token: CAN_GO, canGo: true },
  ].filter(s => s.size > 0)
}

// Cells of a fixed-width LED meter, each segment at least one cell when it has anything
export function meterCells(segments: MeterSegment[], cells = 64): Array<{ token: string; canGo: boolean }> {
  const total = segments.reduce((n, s) => n + s.size, 0)
  if (total === 0) return []
  const counts = segments.map(s => Math.max(1, Math.round((s.size / total) * cells)))
  let over = counts.reduce((a, b) => a + b, 0) - cells
  while (over > 0) {
    const i = counts.indexOf(Math.max(...counts))
    counts[i] -= 1
    over -= 1
  }
  return segments.flatMap((s, i) => Array.from({ length: Math.max(counts[i], 0) }, () => ({ token: s.token, canGo: s.canGo })))
}

export interface ProjectGroup { project: string | null; stacks: InfraStack[]; held: number; canGo: number; openSessions: number }

// Stacks by CW project, projects with something to do first, outside-project stacks last
export function byProject(report: InfraReport): ProjectGroup[] {
  const groups = new Map<string | null, InfraStack[]>()
  for (const s of report.stacks) groups.set(s.project, [...(groups.get(s.project) ?? []), s])
  return [...groups.entries()]
    .map(([project, stacks]) => ({
      project,
      stacks,
      held: stacks.reduce((n, s) => n + s.reclaimable, 0),
      canGo: stacks.filter(s => s.verdict === 'orphan').reduce((n, s) => n + s.reclaimable, 0),
      openSessions: new Set(stacks.filter(s => s.session?.status === 'active').map(s => s.session!.sessionDir)).size,
    }))
    .sort((a, b) => (a.project === null ? 1 : 0) - (b.project === null ? 1 : 0) || b.canGo - a.canGo || b.held - a.held)
}

// Removal of some of the unused images or loose volumes, picked in a step
export function pickedPlan(report: InfraReport, kind: 'images' | 'volumes', picked: Set<string>): RemovePlan | null {
  if (kind === 'images') {
    const list = report.unusedImages.filter(i => picked.has(i.id))
    if (!list.length) return null
    return { ...imagesPlan({ ...report, unusedImages: list })!, title: `Remove ${list.length} unused ${list.length === 1 ? 'image' : 'images'}` }
  }
  const list = report.looseVolumes.filter(v => picked.has(v.name) && !v.protected)
  if (!list.length) return null
  return looseVolumesPlan({ ...report, looseVolumes: list })
}

// The pieces a session variable can use, in the order the editor offers them
export const VAR_PIECES: Array<{ key: string; hint: string }> = [
  { key: 'db', hint: "the session's own database" },
  { key: 'pg.user', hint: 'Postgres user' },
  { key: 'pg.password', hint: 'Postgres password, read from the container' },
  { key: 'pg.port', hint: 'Postgres port on this machine' },
  { key: 'redis.index', hint: "the session's own Redis index" },
  { key: 'redis.port', hint: 'Redis port on this machine' },
]

const slugOf = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')

// The database a sample session gets, named as the server names it (session-envs.ts dbName)
export function sampleDb(project: string, sessionDir = 'task-abc-123'): string {
  const rest = sessionDir.replace(/^task-|^review-/, (m) => (m === 'review-' ? 'r_' : ''))
  return `${slugOf(project)}_${slugOf(rest)}`.slice(0, 58).replace(/_+$/, '')
}

// What a variable becomes for a sample session; the password stays hidden, an unknown piece is shown as missing
export function previewVar(template: string, values: Record<string, string | number | null | undefined>): { text: string; missing: string[] } {
  const missing: string[] = []
  const text = template.replace(/\{([a-z.]+)\}/g, (_, key: string) => {
    if (key === 'pg.password') return values[key] === null || values[key] === undefined ? (missing.push(key), '') : '••••'
    const v = values[key]
    if (v === null || v === undefined || v === '') { missing.push(key); return '' }
    return String(v)
  })
  return { text, missing }
}

export interface VarRow { name: string; value: string }
export const varRows = (vars: Record<string, string>): VarRow[] => Object.entries(vars).map(([name, value]) => ({ name, value }))
export const VAR_NAME_RE = /^[A-Z_][A-Z0-9_]{0,63}$/
export function rowsToVars(rows: VarRow[]): { vars: Record<string, string>; error?: string } {
  const vars: Record<string, string> = {}
  for (const r of rows) {
    const name = r.name.trim()
    if (!name && !r.value.trim()) continue
    if (!VAR_NAME_RE.test(name)) return { vars, error: `${name || 'A variable'} needs a name in capitals, like DATABASE_URL` }
    if (vars[name] !== undefined) return { vars, error: `${name} is there twice` }
    vars[name] = r.value.trim()
  }
  return { vars }
}

// What a session variable holds, in words. "session" kinds differ in every session (that is what keeps sessions apart);
// "fixed" kinds are the same everywhere and only matter for apps that read the connection in pieces
export type VarGroup = 'session' | 'fixed'
export const VAR_KINDS: Array<{ id: string; label: string; template: string; group: VarGroup; hint: string }> = [
  { id: 'db-url', label: "Session's database URL", template: 'postgres://{pg.user}:{pg.password}@localhost:{pg.port}/{db}', group: 'session', hint: "The whole connection in one URL, pointing at this session's own database. For apps that read DATABASE_URL or similar." },
  { id: 'db-name', label: "Session's database name", template: '{db}', group: 'session', hint: "Only the name of this session's own database. For apps that read the connection in pieces (DB_NAME, POSTGRES_DB…)." },
  { id: 'redis-url', label: "Session's Redis URL", template: 'redis://localhost:{redis.port}/{redis.index}', group: 'session', hint: "The whole Redis address with this session's own index. For apps that read REDIS_URL or similar." },
  { id: 'redis-index', label: "Session's Redis index", template: '{redis.index}', group: 'session', hint: "Only this session's own Redis index (a number). For apps that read REDIS_DB or similar." },
  { id: 'db-user', label: 'Database user', template: '{pg.user}', group: 'fixed', hint: 'The same in every session. Only add it if your app reads the connection in pieces and your .env does not already set it.' },
  { id: 'db-password', label: 'Database password', template: '{pg.password}', group: 'fixed', hint: 'The same in every session, read from the container. Only add it if your .env does not already set it.' },
  { id: 'db-port', label: 'Database port', template: '{pg.port}', group: 'fixed', hint: 'The same in every session. Only add it if your .env does not already set it.' },
  { id: 'db-host', label: 'Database host (localhost)', template: 'localhost', group: 'fixed', hint: 'Always localhost. Only add it if your .env does not already set it.' },
  { id: 'redis-port', label: 'Redis port', template: '{redis.port}', group: 'fixed', hint: 'The same in every session. Only add it if your .env does not already set it.' },
]
export const CUSTOM_HINT = 'Write the value yourself. The buttons insert pieces Orky fills in for each session; use {db} or {redis.index} so the value differs per session.'

// whether a template gives each session something of its own; without one, sessions still share your database and Redis
export const isPerSession = (template: string): boolean => /\{(db|redis\.index)\}/.test(template)

export const kindOf = (template: string): string => VAR_KINDS.find(k => k.template === template.trim())?.id ?? 'custom'

export const daysAgo = (iso: string, now = Date.now()): string => {
  const d = Math.floor((now - Date.parse(iso)) / 86_400_000)
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`
}

export interface BaseCopyInput {
  enabled: boolean
  source: string
  container?: string
  // exists null: the copy could not be read, postgres says why (stopped, gone) or error does; template null: the server could not answer
  template: { exists: boolean | null; size: number | null; postgres?: 'running' | 'stopped' | 'gone'; error?: string } | null
  copiedAt?: string
  refreshDays?: number
}
export interface BaseCopyState {
  headline: string
  headlineTone: 'ok' | 'wait' | 'off'
  copy: string
  copyTone: 'ok' | 'wait' | 'muted'
  // Make base copy (primary) when there is none known, Refresh copy otherwise
  action: 'make' | 'refresh'
}

// What a configured project's card says about its base copy. Only a container Docker reports stopped is called stopped;
// a gone container or a psql error is said as such, never covered by "starts on its own"
export function baseCopyState(p: BaseCopyInput, now = Date.now()): BaseCopyState {
  const t = p.template
  const refresh = (p.refreshDays ?? 7) > 0 ? ` · remade every ${p.refreshDays ?? 7} days when nothing uses ${p.source}` : ''
  const made = p.copiedAt ? `made ${daysAgo(p.copiedAt, now)}` : null
  const off = { headline: 'off: sessions use the shared database', headlineTone: 'off' as const }
  const on = { headline: 'new task and review sessions get their own environment', headlineTone: 'ok' as const }
  const warn = (headline: string) => (p.enabled ? { headline, headlineTone: 'wait' as const } : off)

  if (t?.exists === true) {
    const size = t.size ? formatBytes(t.size) : null
    return { ...(p.enabled ? on : off), copy: [size, made ? `${made}${refresh}` : null].filter(Boolean).join(' · '), copyTone: 'ok', action: 'refresh' }
  }
  if (t?.exists === false) {
    return { ...warn('on, but sessions get no database until the base copy is made'), copy: 'not made yet: sessions cannot get a database', copyTone: 'wait', action: 'make' }
  }
  if (t?.postgres === 'gone') {
    return {
      ...warn('on, but its Postgres container is gone'),
      copy: `${p.container ?? 'the Postgres container'} no longer exists: sessions cannot get a database until it is back (docker compose up) or Settings points at another`,
      copyTone: 'wait', action: made ? 'refresh' : 'make',
    }
  }
  if (t?.postgres === 'stopped') {
    return made
      ? { ...(p.enabled ? on : off), copy: `${made} · Postgres stopped, so its size is not shown; it starts on its own when a session needs it`, copyTone: 'muted', action: 'refresh' }
      : { ...warn('on, but the base copy cannot be checked while Postgres is stopped'), copy: 'Postgres stopped: Make base copy starts it and makes the copy', copyTone: 'wait', action: 'make' }
  }
  // running but psql failed, Docker unreachable, or no answer from the server
  return {
    ...warn('on, but the base copy could not be checked'),
    copy: `could not check the base copy${t?.error ? `: ${t.error}` : ''}`,
    copyTone: 'wait', action: made ? 'refresh' : 'make',
  }
}
