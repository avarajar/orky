import { HOME } from './data.mjs'
import { Answer, refuse } from './router.mjs'

// This Mac: Docker and the session databases, the phone, voice, account logins and health.

const MB = 1024 ** 2, GB = 1024 ** 3
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR
const sum = (list, of) => list.reduce((n, x) => n + of(x), 0)
let hex = 0x3f9a1c0
const id = () => `${(hex += 7919).toString(16)}${(hex * 31).toString(16)}`.padEnd(64, '0').slice(0, 64)

/* ── Docker ── */

function infraRoutes(router, world, cw) {
  const isOpen = (project, dir) => cw.sessions.get(`${project}::${dir}`)?.cw.status === 'active'
  const stack = (name, project, folder, containers, volumes, verdict, reason, session = null) => ({
    key: name, name, folder, project, session, verdict, reason,
    containers: containers.map(([service, image, state = 'running']) => ({ id: id(), name: `${name}-${service}-1`, image, state })),
    volumes: volumes.map(([volume, size, kept = false]) => ({ name: `${name}_${volume}`, size, protected: kept, compose: name })),
  })
  const code = `${HOME}/code`
  let stacks = [
    stack('acorn', 'acorn', `${code}/acorn`, [['postgres', 'postgres:17'], ['redis', 'redis:8-alpine'], ['mailpit', 'axllent/mailpit']], [['pgdata', 2.6 * GB, true], ['redis', 41 * MB]], 'in-use', 'Sessions of acorn have their databases here'),
    stack('acorn-acn-187', 'acorn', `${code}/acorn/.tasks/ACN-187`, [['postgres', 'postgres:17'], ['web', 'acorn-web:acn-187']], [['pgdata', 1.4 * GB]], 'orphan', 'Its session is done and its folder is gone', { project: 'acorn', sessionDir: 'task-ACN-187', label: 'ACN-187', status: 'done' }),
    stack('lighthouse', 'lighthouse', `${code}/lighthouse`, [['db', 'postgres:16'], ['queue', 'nats:2.11']], [['db', 890 * MB]], 'idle', 'Running for 3 days with no open terminal in its folder'),
    stack('tidepool-tiles', 'tidepool', `${code}/tidepool`, [['tiles', 'maptiler/tileserver-gl', 'exited']], [['tiles', 1.1 * GB]], 'stopped', 'Stopped, and tidepool is still here'),
  ]
  let images = [['acorn-web:acn-172', 1.3 * GB, 21], ['acorn-web:acn-180', 1.3 * GB, 12], ['node:22-slim', 248 * MB, 60], ['postgres:15', 431 * MB, 140]].map(([tag, size, days]) => ({ id: `sha256:${id()}`, tags: [tag], size, created: Math.round((world.now - days * DAY) / 1000) }))
  let loose = [{ name: 'mapmaker_osm-extract', size: 3.2 * GB, protected: true, compose: 'mapmaker' }, { name: 'acorn-acn-172_pgdata', size: 1.2 * GB, protected: false, compose: 'acorn-acn-172' }, { name: 'c81f20aa97b4', size: 118 * MB, protected: false }]
  let cache = { entries: 64, reclaimable: 5.7 * GB }
  let cliMatches = true
  const settings = { protectedVolumes: ['acorn_pgdata', 'mapmaker_osm-extract'], warnBytes: 20 * GB }
  const databases = () => [...cw.sessions.values()].filter(s => s.cw.project === 'acorn' && ['task', 'review'].includes(s.cw.type) && s.cw.status === 'active')

  const report = () => {
    const listed = stacks.map((s) => {
      const free = sum(s.volumes.filter(v => !v.protected), v => v.size)
      return { ...s, running: s.containers.filter(c => c.state === 'running').length, reclaimable: free + s.containers.length * 6 * MB, ...(s.key === 'acorn' && databases().length ? { holds: databases().map(d => d.cw.sessionDir) } : {}) }
    })
    const volumes = [...stacks.flatMap(s => s.volumes), ...loose]
    const disk = { images: sum(images, i => i.size) + 3.4 * GB, volumes: sum(volumes, v => v.size), containers: sum(listed, s => s.containers.length) * 6 * MB, buildCache: cache.reclaimable }
    return {
      stacks: listed, unusedImages: images, looseVolumes: loose, buildCache: cache, disk: { ...disk, total: sum(Object.values(disk), n => n) },
      totals: {
        containers: sum(listed, s => s.containers.length), running: sum(listed, s => s.running), images: images.length + 8, volumes: volumes.length,
        reclaimable: sum(listed.filter(s => s.verdict === 'orphan'), s => s.reclaimable) + sum(images, i => i.size) + sum(loose.filter(v => !v.protected), v => v.size) + cache.reclaimable,
        suggestions: listed.filter(s => s.verdict === 'orphan' || s.verdict === 'idle').length,
      },
    }
  }
  router.get('/api/infra/status', () => ({
    runtime: 'docker', info: { cpus: 8, memory: 12 * GB, version: '29.1.3' }, socket: '/var/run/docker.sock', reachable: true, warnBytes: settings.warnBytes, report: report(), readAt: Date.now(),
    cli: { current: cliMatches ? 'default' : 'other', host: 'unix:///var/run/docker.sock', matches: cliMatches, fixable: true },
  }))
  router.post('/api/infra/use-context', () => { cliMatches = true; return { context: 'default' } })
  router.get('/api/infra/settings', () => settings)
  router.put('/api/infra/settings', ({ body }) => {
    if (!Array.isArray(body.protectedVolumes) || typeof body.warnBytes !== 'number') return refuse(400, 'protectedVolumes must be a list of volume names')
    Object.assign(settings, { protectedVolumes: body.protectedVolumes, warnBytes: body.warnBytes })
    for (const v of [...stacks.flatMap(s => s.volumes), ...loose]) v.protected = settings.protectedVolumes.includes(v.name)
    return settings
  })
  router.post('/api/infra/stop', ({ body }) => {
    if (!body.containers?.length) return refuse(400, 'containers must be a list of container ids')
    for (const s of stacks) {
      for (const c of s.containers) if (body.containers.includes(c.id)) c.state = 'exited'
      if (s.verdict !== 'orphan' && s.containers.every(c => c.state !== 'running')) Object.assign(s, { verdict: 'stopped', reason: `Stopped, and ${s.project} is still here` })
    }
    return { results: body.containers.map(target => ({ target, ok: true })) }
  })
  router.post('/api/infra/remove', ({ body }) => {
    if (body.confirm !== true) return refuse(400, 'removing needs confirm: true')
    const { containers = [], volumes = [], images: tags = [] } = body
    const kept = volumes.filter(v => settings.protectedVolumes.includes(v))
    const gone = v => volumes.includes(v.name) && !kept.includes(v.name)
    for (const s of stacks) { s.containers = s.containers.filter(c => !containers.includes(c.id)); s.volumes = s.volumes.filter(v => !gone(v)) }
    loose = [...loose.filter(v => !gone(v)), ...stacks.filter(s => !s.containers.length).flatMap(s => s.volumes)]
    stacks = stacks.filter(s => s.containers.length)
    images = images.filter(i => !tags.includes(i.id))
    return { results: [...containers, ...volumes.filter(v => !kept.includes(v)), ...tags].map(target => ({ target, ok: true })), skipped: kept }
  })
  router.post('/api/infra/prune-build-cache', ({ body }) => {
    if (body.confirm !== true) return refuse(400, 'pruning needs confirm: true')
    const reclaimed = cache.reclaimable
    cache = { entries: 0, reclaimable: 0 }
    return { reclaimed }
  })

  /* ── Each session's own database ── */

  const URLS = { DATABASE_URL: 'postgres://{pg.user}:{pg.password}@localhost:{pg.port}/{db}', REDIS_URL: 'redis://localhost:{redis.port}/{redis.index}' }
  const configs = { acorn: { enabled: true, postgres: { container: 'acorn-postgres-1', user: 'acorn', port: 5432, source: 'acorn_dev' }, redis: { container: 'acorn-redis-1', port: 6379 }, vars: { ...URLS }, copiedAt: new Date(world.now - 2 * DAY).toISOString(), refreshDays: 7 } }
  const dropped = new Set()
  const sizeOf = { 'task-ACN-214': 198 * MB, 'task-ACN-198': 186 * MB }
  const slug = text => text.toLowerCase().replace(/^task-/, '').replace(/^review-/, 'r_').replace(/[^a-z0-9]+/g, '_')
  const environments = () => databases().filter(s => configs.acorn.enabled && !dropped.has(s.cw.sessionDir))
    .map((s, i) => ({ project: 'acorn', sessionDir: s.cw.sessionDir, db: `acorn_${slug(s.cw.sessionDir)}`, redisIndex: i + 1, created: s.cw.created, vars: Object.keys(configs.acorn.vars) }))
  const detected = {
    acorn: { postgres: { container: 'acorn-postgres-1', user: 'acorn', port: 5432, databases: ['acorn_dev', 'acorn_test'], defaultDb: 'acorn_dev' }, redis: { container: 'acorn-redis-1', port: 6379 }, vars: URLS },
    lighthouse: { postgres: { container: 'lighthouse-db-1', user: 'lighthouse', port: 5433, databases: ['lighthouse'], defaultDb: 'lighthouse' }, redis: null, vars: { DATABASE_URL: URLS.DATABASE_URL } },
  }
  const overview = () => Object.keys(world.projects).map((project) => {
    const container = detected[project]?.postgres.container
    const running = Boolean(container) && stacks.some(s => s.containers.some(c => c.name === container && c.state === 'running'))
    const compose = project === 'tidepool' ? { file: 'compose.yaml', service: 'db' } : null
    return { project, state: configs[project] ? (configs[project].enabled ? 'on' : 'off') : container ? (running ? 'ready' : 'stopped') : compose ? 'compose' : 'none', postgres: container ? { container, running } : null, compose, ...(configs[project] ? { running } : {}) }
  })
  router.get('/api/infra/envs', () => ({
    projects: Object.entries(configs).map(([project, config]) => ({
      project, config, template: { template: `orky_tpl_${project}`, exists: Boolean(config.copiedAt), size: config.copiedAt ? 172 * MB : null, postgres: 'running' },
      sizes: project === 'acorn' ? Object.fromEntries(environments().map(e => [e.db, sizeOf[e.sessionDir] ?? 174 * MB])) : {},
    })),
    sessions: environments(), overview: overview(),
  }))
  router.post('/api/infra/envs/:project/detect', ({ params }) => detected[params.project] ?? { postgres: null, redis: null, vars: URLS })
  router.put('/api/infra/envs/:project', ({ params, body }) => configs[params.project] = { ...configs[params.project], ...body })
  const makeCopy = (project) => {
    configs[project].copiedAt = new Date().toISOString()
    return { template: `orky_tpl_${project}`, size: 172 * MB }
  }
  router.post('/api/infra/envs/:project/template', ({ params }) => configs[params.project] ? makeCopy(params.project) : refuse(400, 'This project has no session environments yet'))
  router.post('/api/infra/envs/:project/turn-on', ({ params: { project } }) => {
    const found = detected[project] ?? { postgres: { container: `${project}-db-1`, user: project, port: 5434, databases: [project], defaultDb: project }, redis: null, vars: { DATABASE_URL: URLS.DATABASE_URL } }
    const { databases: _, defaultDb, ...postgres } = found.postgres
    detected[project] = found
    configs[project] = { enabled: true, postgres: { ...postgres, source: defaultDb }, ...(found.redis ? { redis: found.redis } : {}), vars: { ...found.vars }, refreshDays: 7 }
    return { copy: makeCopy(project), config: configs[project], files: ['.env.example'] }
  })
  router.post('/api/infra/envs/:project/start-postgres', ({ params }) => {
    const mine = stacks.filter(s => s.project === params.project).flatMap(s => s.containers).filter(c => c.image.startsWith('postgres'))
    for (const c of mine) c.state = 'running'
    return { started: mine.map(c => c.name) }
  })
  router.post('/api/infra/envs/:project/sessions/:dir', ({ params }) => {
    dropped.delete(params.dir)
    return environments().find(e => e.project === params.project && e.sessionDir === params.dir) ?? refuse(409, 'Session environments are off for this project')
  })
  router.delete('/api/infra/envs/:project/sessions/:dir', ({ params, body }) => {
    if (body.confirm !== true) return refuse(400, 'removing needs confirm: true')
    const env = isOpen(params.project, params.dir) ? environments().find(e => e.sessionDir === params.dir) : null
    dropped.add(params.dir)
    return { dropped: env ? [env.db] : [] }
  })
}

/* ── Phone access ── */

// a drawing that looks like a QR code; it opens nothing
function fakeQr() {
  const size = 29
  const finder = (x, y) => [[0, 0], [size - 7, 0], [0, size - 7]].map(([fx, fy]) => [x - fx, y - fy]).find(([a, b]) => a >= -1 && b >= -1 && a <= 7 && b <= 7)
  let seed = 7, path = ''
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    seed = (seed * 1103515245 + 12345) % 2147483648
    const f = finder(x, y)
    const ring = f ? Math.max(Math.abs(f[0] - 3), Math.abs(f[1] - 3)) : 0
    if (f ? ring !== 2 && ring < 4 : seed % 1000 < 480) path += `M${x + 1} ${y + 1}h1v1h-1z`
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size + 2} ${size + 2}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${size + 2}v${size + 2}H0z"/><path d="${path}"/></svg>`
}

function phoneRoutes(router, world, cw) {
  const devices = [
    { id: 'd1', name: 'Pocket phone', createdAt: world.now - 24 * DAY, lastSeen: world.now - 4 * MIN },
    { id: 'd2', name: 'Kitchen tablet', createdAt: world.now - 61 * DAY, lastSeen: world.now - 9 * DAY },
  ]
  const awake = { enabled: true, mode: 'sessions', waitingHours: 4, batteryWhileWorking: false }
  let enabled = true, served = true
  const host = 'demo-mac.tailnet.example'
  const keepAwake = () => {
    const running = [...cw.sessions.values()].filter(s => s.state?.state === 'working').length
    const waiting = [...cw.sessions.entries()].filter(([, s]) => ['waiting', 'permission'].includes(s.state?.state)).sort((a, b) => b[1].state.since - a[1].state.since)[0]
    const until = running || !waiting || awake.waitingHours === null ? null : waiting[1].state.since + awake.waitingHours * HOUR
    return { ...awake, onPower: true, holding: awake.enabled && (running > 0 || Boolean(waiting)), until, reason: running ? null : waiting?.[0] ?? null, running }
  }
  const status = () => ({
    enabled, listening: enabled ? { host: '100.64.0.12', port: 3001 } : null, tailscale: { installed: true, ip: '100.64.0.12', dnsName: host, userspace: false },
    serve: { configured: enabled && served, owned: served, command: served ? null : 'tailscale serve --bg --https=443 http://100.64.0.12:3001' }, phoneUrl: enabled ? (served ? `https://${host}` : 'http://100.64.0.12:3001') : null, keepAwake: keepAwake(), devices,
  })
  router.get('/api/phone/status', status)
  router.put('/api/phone/enabled', ({ body }) => { enabled = body.on === true; return status() })
  router.put('/api/phone/keep-awake', ({ body: { on, ...rest } }) => { Object.assign(awake, rest, on === undefined ? {} : { enabled: on }); return status() })
  router.post('/api/phone/serve', () => { served = true; return status() })
  router.post('/api/phone/pair-code', () => enabled ? { code: '408 215'.replace(' ', ''), expiresAt: Date.now() + 5 * MIN, url: `${status().phoneUrl}/pair?code=408215`, qrSvg: fakeQr() } : refuse(409, 'Phone access is off'))
  router.put('/api/phone/devices/:id', ({ params, body }) => {
    const device = devices.find(d => d.id === params.id)
    if (!device) return refuse(404, 'No such device')
    device.name = body.name
    return { ok: true, devices }
  })
  router.delete('/api/phone/devices/:id', ({ params }) => {
    const i = devices.findIndex(d => d.id === params.id)
    if (i < 0) return refuse(404, 'No such device')
    devices.splice(i, 1)
    return { ok: true, devices }
  })
  router.get('/api/phone/me', () => ({ device: devices[0] ?? null, keepAwake: keepAwake() }))
  router.get('/api/phone/push/key', () => ({ key: 'BDd3_hVL9fZi9Ybo2UUzA284WG5FZR30_95YeZJsiApwXKpNcF1rRPF3foIiBHXRdJI2Qhumhf6_LFTeZaNndIo' }))
  router.post('/api/phone/push/subscribe', () => ({ ok: true }))
  router.post('/api/phone/push/unsubscribe', () => ({ ok: true }))
}

/* ── Voice ── */

function voiceRoutes(router) {
  const path = `${HOME}/.forge/models/ggml-small.bin`
  router.get('/api/voice/status', () => ({ ready: true, binary: '/opt/homebrew/bin/whisper-cli', install: 'brew install whisper-cpp', model: { name: 'small', path, present: true }, download: null, downloadError: null }))
  router.post('/api/voice/model', () => ({ ready: true, binary: '/opt/homebrew/bin/whisper-cli', install: 'brew install whisper-cpp', model: { name: 'small', path, present: true }, download: null, downloadError: null }))
  router.post('/api/voice/transcribe', () => ({ text: 'Fix the order totals in acorn when a gift card covers the whole basket.' }))
}

/* ── Account logins ── */

function loginRoutes(router, world, cw) {
  const logins = new Map()
  const keyOf = p => `${p.name}:${p.harness}`
  router.post('/api/cw/accounts/:name/login', ({ params, body }) => {
    if (body.harness !== 'codex') return new Answer(400, { ok: false, error: `${body.harness} has no headless login` })
    const login = { account: params.name, harness: 'codex', status: 'running', url: 'https://auth.example.com/device', code: 'WXYZ-2468', exitCode: null, output: ['Open the page and enter the code.'], startedAt: new Date().toISOString() }
    logins.set(`${params.name}:codex`, login)
    return { ok: true, login }
  })
  router.get('/api/cw/accounts/:name/login/:harness', ({ params }) => {
    const login = logins.get(keyOf(params))
    if (!login) return new Answer(404, { ok: false, error: 'No login in progress' })
    if (login.status === 'running' && Date.now() - Date.parse(login.startedAt) > 12_000) {
      Object.assign(login, { status: 'exited', exitCode: 0 })
      cw.connect(params.name, params.harness)
    }
    return { ok: true, login }
  })
  router.delete('/api/cw/accounts/:name/login/:harness', ({ params }) => { logins.delete(keyOf(params)); return { ok: true } })
  router.post('/api/cw/accounts/:name/api-key', ({ params, body }) => {
    if (body.harness !== 'codex') return new Answer(400, { ok: false, error: `${body.harness} has no API key login` })
    if (!body.apiKey?.trim()) return new Answer(400, { ok: false, error: 'An API key is required' })
    cw.connect(params.name, body.harness)
    return { ok: true }
  })
}

export default function machine(router, world, cw) {
  infraRoutes(router, world, cw)
  phoneRoutes(router, world, cw)
  voiceRoutes(router)
  loginRoutes(router, world, cw)
  router.get('/api/health', () => ({ status: 'ok', version: '1.0.0', modules: 4 }))
  router.get('/api/projects', () => [])
}
