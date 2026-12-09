import { describe, it, expect } from 'vitest'
import type { InfraReport, InfraStack, InfraStatus } from '@forge-dev/core'
import { byProject, cleanupSteps, diskSegments, formatBytes, headline, imagesPlan, infraBadge, looseVolumesPlan, meterCells, orphansPlan, pickedPlan, previewVar, rowsToVars, sampleDb, stackPlan } from './infra.js'

const GB = 1024 ** 3

const stack = (over: Partial<InfraStack>): InfraStack => ({
  key: 'compose:x', name: 'x', folder: '/w/x', project: 'atlas', session: null,
  containers: [{ id: 'c1', name: 'x-db-1', image: 'postgres:17', state: 'exited' }],
  volumes: [{ name: 'x_pg', size: 2 * GB, protected: false }],
  running: 0, verdict: 'orphan', reason: '', reclaimable: 2 * GB, ...over,
})

const report = (over: Partial<InfraReport> = {}): InfraReport => ({
  stacks: [
    stack({}),
    stack({ key: 'compose:y', name: 'y', containers: [{ id: 'c2', name: 'y-db-1', image: '', state: 'exited' }], volumes: [{ name: 'seed', size: GB, protected: true }], reclaimable: 0 }),
    stack({ key: 'compose:z', name: 'z', verdict: 'in-use', containers: [{ id: 'c3', name: 'z', image: '', state: 'running' }] }),
  ],
  unusedImages: [{ id: 'sha256:abcdef1234567890', tags: [], size: GB, created: null }, { id: 'sha256:2', tags: ['postgres:15'], size: GB, created: null }],
  looseVolumes: [{ name: 'anon', size: GB, protected: false }, { name: 'keep', size: GB, protected: true }],
  buildCache: { entries: 0, reclaimable: 0 },
  disk: { images: 2 * GB, volumes: 3 * GB, containers: 0, buildCache: 0, total: 5 * GB },
  totals: { containers: 3, running: 1, images: 2, volumes: 4, reclaimable: 5 * GB, suggestions: 2 },
  ...over,
})

describe('formatBytes', () => {
  it('reads like a person would say it', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(1536)).toBe('1.5 KB')
    expect(formatBytes(2.5 * GB)).toBe('2.5 GB')
    expect(formatBytes(159 * GB)).toBe('159 GB')
  })
})

describe('removal plans', () => {
  it('takes a stack with its volumes but keeps protected ones', () => {
    const p = stackPlan(report().stacks[1])
    expect(p.containers).toEqual(['c2'])
    expect(p.volumes).toEqual([])
    expect(p.lines).toEqual([{ label: 'container y-db-1' }, { label: 'volume seed', size: GB, kept: true }])
  })

  it('takes only the containers of a stack that is not orphaned, offering its volumes', () => {
    const p = stackPlan(stack({ verdict: 'stopped', reclaimable: 2 * GB + 10 }))
    expect(p.volumes).toEqual([])
    expect(p.optionalVolumes).toEqual([{ name: 'x_pg', size: 2 * GB }])
    expect(p.size).toBe(10)
  })

  it('gathers only orphaned stacks', () => {
    const p = orphansPlan(report())!
    expect(p.title).toBe('Remove 2 orphaned stacks')
    expect(p.containers).toEqual(['c1', 'c2'])
    expect(p.volumes).toEqual(['x_pg'])
    expect(p.size).toBe(2 * GB)
    expect(orphansPlan(report({ stacks: [] }))).toBeNull()
  })

  it('names images by tag, or by short id when untagged', () => {
    expect(imagesPlan(report())!.lines.map(l => l.label)).toEqual(['abcdef123456', 'postgres:15'])
  })

  it('leaves protected loose volumes out', () => {
    expect(looseVolumesPlan(report())!.volumes).toEqual(['anon'])
  })
})

describe('infraBadge', () => {
  const status = (r: InfraReport | null, warnBytes = 20 * GB): InfraStatus => ({ runtime: 'kiri', socket: '/k', reachable: !!r, info: null, warnBytes, report: r, readAt: 0 })
  it('counts suggestions and turns warm past the threshold', () => {
    expect(infraBadge(status(report()))).toEqual({ count: 2, warm: false })
    expect(infraBadge(status(report(), 4 * GB))).toEqual({ count: 2, warm: true })
  })
  it('stays quiet when there is nothing to do or no reading', () => {
    expect(infraBadge(status(report({ totals: { containers: 0, running: 0, images: 0, volumes: 0, reclaimable: 0, suggestions: 0 } })))).toBeNull()
    expect(infraBadge(status(null))).toBeNull()
  })
})

describe('the cleanup brief', () => {
  const r = report({ stacks: [...report().stacks, stack({ key: 'compose:w', name: 'w', verdict: 'idle', running: 1, reclaimable: 3 * GB })] })

  it('orders steps: orphans, idle, images, volumes, cache', () => {
    expect(cleanupSteps(r).map(s => s.kind)).toEqual(['orphan', 'orphan', 'idle', 'images', 'volumes'])
    expect(cleanupSteps(report({ buildCache: { entries: 3, reclaimable: 10 } })).at(-1)).toEqual({ kind: 'cache', frees: 10, entries: 3 })
  })

  it('says what needs the person and what clearing frees', () => {
    expect(headline(report())).toEqual({ lead: 'Two stacks need you. Clearing what nothing uses frees', amount: '5.0 GB' })
    expect(headline(report({ totals: { containers: 0, running: 0, images: 0, volumes: 0, reclaimable: 0, suggestions: 0 } })).amount).toBeNull()
  })

  it('splits the disk into kept and can-go segments', () => {
    expect(diskSegments(r).map(s => [s.key, s.size, s.canGo])).toEqual([
      ['in-use', 2 * GB, false], ['idle', 3 * GB, false], ['orphans', 2 * GB, true], ['images', 2 * GB, true], ['volumes', GB, true],
    ])
  })

  it('fills a meter of fixed width, every segment visible', () => {
    const cells = meterCells([{ key: 'a', label: '', size: 1000, token: '--a', canGo: false }, { key: 'b', label: '', size: 1, token: '--b', canGo: true }], 20)
    expect(cells).toHaveLength(20)
    expect(cells.filter(c => c.token === '--b')).toHaveLength(1)
  })

  it('groups stacks by project, outside projects last', () => {
    const groups = byProject(report({ stacks: [stack({ project: null, key: 'k', name: 'loose' }), ...report().stacks] }))
    expect(groups.map(g => [g.project, g.stacks.length])).toEqual([['atlas', 3], [null, 1]])
  })

  it('removes only the picked images or unprotected volumes', () => {
    expect(pickedPlan(report(), 'images', new Set(['sha256:2']))!.images).toEqual(['sha256:2'])
    expect(pickedPlan(report(), 'volumes', new Set(['keep']))).toBeNull()
    expect(pickedPlan(report(), 'volumes', new Set(['anon', 'keep']))!.volumes).toEqual(['anon'])
  })
})

describe('session variables', () => {
  it('names the sample database like the server does', () => {
    expect(sampleDb('triton')).toBe('triton_abc_123')
    expect(sampleDb('My App', 'review-pr-45')).toBe('my_app_r_pr_45')
  })

  it('previews a variable with the password hidden and says what is missing', () => {
    const values = { 'pg.user': 'dev', 'pg.password': 'secret', 'pg.port': 5432, db: 'triton_abc_123', 'redis.port': null, 'redis.index': 1 }
    expect(previewVar('postgres://{pg.user}:{pg.password}@localhost:{pg.port}/{db}', values)).toEqual({ text: 'postgres://dev:••••@localhost:5432/triton_abc_123', missing: [] })
    expect(previewVar('redis://localhost:{redis.port}/{redis.index}', values)).toEqual({ text: 'redis://localhost:/1', missing: ['redis.port'] })
  })

  it('turns rows into variables, refusing bad or repeated names', () => {
    expect(rowsToVars([{ name: 'DATABASE_URL', value: ' x ' }, { name: '', value: '' }])).toEqual({ vars: { DATABASE_URL: 'x' } })
    expect(rowsToVars([{ name: 'database_url', value: 'x' }]).error).toMatch(/capitals/)
    expect(rowsToVars([{ name: 'A', value: '1' }, { name: 'A', value: '2' }]).error).toMatch(/twice/)
  })
})

describe('variable kinds', () => {
  it('names what a template holds, or calls it custom', async () => {
    const { kindOf, VAR_KINDS } = await import('./infra.js')
    expect(kindOf('postgres://{pg.user}:{pg.password}@localhost:{pg.port}/{db}')).toBe('db-url')
    expect(kindOf(' {db} ')).toBe('db-name')
    expect(kindOf('redis://localhost:{redis.port}/{redis.index}')).toBe('redis-url')
    expect(kindOf('postgres://other')).toBe('custom')
    expect(new Set(VAR_KINDS.map(k => k.id)).size).toBe(VAR_KINDS.length)
  })

  it('tells per-session kinds from the ones that are the same everywhere', async () => {
    const { VAR_KINDS, isPerSession } = await import('./infra.js')
    for (const k of VAR_KINDS) expect(isPerSession(k.template)).toBe(k.group === 'session')
    expect(isPerSession('postgresql://u@h/{db}?ssl=1')).toBe(true)
    expect(isPerSession('postgres://u@h/app_dev')).toBe(false)
  })
})

describe('base copy state', () => {
  const now = Date.parse('2026-12-09T20:00:00Z')
  const base = { enabled: true, source: 'triton', container: 'triton_pg', copiedAt: '2026-12-08T00:34:44Z' }

  it('does not call a copy missing while Postgres is stopped', async () => {
    const { baseCopyState } = await import('./infra.js')
    const s = baseCopyState({ ...base, template: { exists: null, size: null, postgres: 'stopped' } }, now)
    expect(s).toMatchObject({ headlineTone: 'ok', copyTone: 'muted', action: 'refresh' })
    expect(s.copy).toMatch(/^made yesterday · Postgres stopped/)
  })

  it('says it cannot check a copy it never made while Postgres is stopped', async () => {
    const { baseCopyState } = await import('./infra.js')
    const s = baseCopyState({ enabled: true, source: 'triton', template: { exists: null, size: null, postgres: 'stopped' } }, now)
    expect(s).toMatchObject({ headlineTone: 'wait', action: 'make' })
    expect(s.headline).toMatch(/cannot be checked/)
  })

  it('never says stopped for a running Postgres that failed, a gone container or no answer', async () => {
    const { baseCopyState } = await import('./infra.js')
    const failed = baseCopyState({ ...base, template: { exists: null, size: null, postgres: 'running', error: 'role "x" does not exist' } }, now)
    expect(failed).toMatchObject({ headlineTone: 'wait', copyTone: 'wait', copy: 'could not check the base copy: role "x" does not exist' })
    const gone = baseCopyState({ ...base, template: { exists: null, size: null, postgres: 'gone' } }, now)
    expect(gone).toMatchObject({ headlineTone: 'wait', copyTone: 'wait' })
    expect(gone.copy).toMatch(/^triton_pg no longer exists/)
    const none = baseCopyState({ ...base, template: null }, now)
    expect(none).toMatchObject({ headlineTone: 'wait', copy: 'could not check the base copy' })
    for (const s of [failed, gone, none]) expect(s.copy).not.toMatch(/stopped|on its own/)
  })

  it('warns in the header when an enabled project has no copy', async () => {
    const { baseCopyState } = await import('./infra.js')
    const s = baseCopyState({ enabled: true, source: 'triton', template: { exists: false, size: null, postgres: 'running' } }, now)
    expect(s).toMatchObject({ headlineTone: 'wait', copyTone: 'wait', action: 'make' })
    expect(s.headline).toMatch(/no database until the base copy/)
  })

  it('shows size, age and refresh for a copy that is there', async () => {
    const { baseCopyState } = await import('./infra.js')
    const s = baseCopyState({ ...base, template: { exists: true, size: 2048, postgres: 'running' } }, now)
    expect(s).toMatchObject({ headlineTone: 'ok', copyTone: 'ok', action: 'refresh' })
    expect(s.copy).toBe('2.0 KB · made yesterday · remade every 7 days when nothing uses triton')
    expect(baseCopyState({ ...base, enabled: false, template: { exists: true, size: 2048 } }, now).headlineTone).toBe('off')
  })
})

describe('stacks holding session environments', () => {
  it('warns before stopping or removing a stack that open sessions use', async () => {
    const { heldWarning, stackPlan } = await import('./infra.js')
    const s = { key: 'k', name: 'triton', folder: '/w/triton', project: 'triton', session: null, containers: [{ id: 'c1', name: 'triton_pg', image: 'postgres', state: 'exited' }], volumes: [], running: 0, verdict: 'stopped', reason: '', holds: ['BE-15', 'MOB-207'], reclaimable: 0 } as unknown as InfraStack
    expect(heldWarning(s, 'stop')).toMatch(/^Sessions BE-15, MOB-207 keep their database and Redis here/)
    // no volume: the databases live in the containers, so removing them deletes the sessions' data
    expect(stackPlan(s).warning).toMatch(/deletes those sessions' databases and the base copy for good/)
    const withVolume = { ...s, volumes: [{ name: 'triton_pg_data', size: 100, protected: false }] } as unknown as InfraStack
    expect(stackPlan(withVolume).warning).toMatch(/data is kept.*Turn on again/)
    // ticking a volume would delete their databases, so none is offered
    expect(stackPlan(withVolume).optionalVolumes).toEqual([])
    expect(stackPlan({ ...withVolume, holds: undefined }).optionalVolumes).toEqual([{ name: 'triton_pg_data', size: 100 }])
    expect(heldWarning({ ...s, holds: undefined }, 'stop')).toBeUndefined()
    expect(stackPlan({ ...s, holds: undefined }).warning).toBeUndefined()
  })
})
