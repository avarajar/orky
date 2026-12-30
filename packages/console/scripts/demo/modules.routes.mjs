import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { Answer, refuse } from './router.mjs'

// Two small modules with a real page and banner, one turned off, and qa-pilot's pull requests.

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR
const js = text => new Answer(200, text, 'text/javascript; charset=utf-8')
const problem = (status, code, message) => new Answer(status, { code, message })

const RELEASES_VIEW = `
import { h } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { ActionButton, Badge } from '@forge-dev/ui'
const TONE = { shipped: 'var(--green)', next: 'var(--accent)', later: 'var(--ink-3)' }
const row = { display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 0', borderTop: '1px solid var(--hair)' }
function Releases({ forge }) {
  const [list, setList] = useState([])
  const load = () => forge.route('/releases').then(setList)
  useEffect(() => { load() }, [])
  const ship = id => forge.action('ship', { id }).then(done => { if (done) load() })
  return h('div', { style: { padding: '22px' } }, list.map(r => h('section', { key: r.id, style: { marginBottom: '32px' } },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '10px' } },
      h('h2', { style: { margin: 0, fontSize: '17px', fontWeight: 600 } }, r.title), h(Badge, { label: r.state, color: TONE[r.state] }),
      h('span', { style: { flex: 1, color: 'var(--ink-3)', fontSize: '13px' } }, r.when),
      r.state === 'next' && h(ActionButton, { label: 'Ship it', size: 'sm', onClick: () => ship(r.id) })),
    r.items.map(i => h('div', { key: i.key, style: row },
      h('span', { class: 'mono', style: { width: '76px', color: 'var(--ink-3)', fontSize: '12px' } }, i.key), h('span', { style: { flex: 1 } }, i.title),
      i.session && h(ActionButton, { label: 'Open', size: 'sm', variant: 'secondary', onClick: () => forge.openSession(...i.session.split('::')) }))))))
}
export default { id: 'releases', title: 'Releases', component: Releases }
`
const RELEASES_BANNER = `
import { h } from 'preact'
import { ActionButton } from '@forge-dev/ui'
function Banner({ forge }) {
  return h('div', { style: { display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 14px', borderRadius: '12px', background: 'var(--card)', border: '1px solid var(--hair)' } },
    h('span', { style: { flex: 1 } }, 'Acorn 2.8 ships on Thursday. Two of its three tickets are still open.'),
    h(ActionButton, { label: 'See the release', size: 'sm', variant: 'secondary', onClick: () => forge.openPage() }))
}
export default { id: 'releases-banner', title: 'Releases', component: Banner }
`
const HARBOR_VIEW = `
import { h } from 'preact'
import { useEffect, useState } from 'preact/hooks'
function Harbor({ forge }) {
  const [tides, setTides] = useState([])
  useEffect(() => { forge.route('/tides').then(setTides) }, [])
  return h('div', { style: { padding: '22px' } }, h('table', { style: { width: '100%', borderCollapse: 'collapse' } }, h('tbody', null, tides.map(t =>
    h('tr', { key: t.at, style: { borderTop: '1px solid var(--hair)' } }, h('td', { style: { padding: '10px 0' } }, t.kind), h('td', null, t.at), h('td', { style: { textAlign: 'right' } }, t.height + ' m'))))))
}
export default { id: 'harbor', title: 'Harbour board', component: Harbor }
`

function moduleRoutes(router, world) {
  const bundles = { releases: { view: RELEASES_VIEW, banner: RELEASES_BANNER }, harbor: { view: HARBOR_VIEW } }
  const entry = (id, displayName, version, more) => ({ id, name: `forge-mod-${id}`, version, displayName, source: 'installed', state: 'enabled', removable: true, ...more })
  const viewOf = (id, title, version) => ({ url: `/api/modules/${id}/view.js`, title, version })
  let modules = [
    entry('releases', 'Releases', '1.3.0', {
      icon: 'rocket', color: '#4463e4', permissions: { network: ['api.linear.app'], cw: ['start'] }, view: viewOf('releases', 'Releases', '1.3.0'), banner: { url: '/api/modules/releases/banner.js', version: 1, enabled: false },
      actions: [{ id: 'ship', label: 'Ship a release', effect: 'external' }],
      settingsSchema: {
        project: { type: 'string', label: 'Project', help: 'The project whose releases you follow.', default: 'acorn' },
        weeks: { type: 'number', label: 'Weeks ahead', help: 'How far ahead to look.', default: 4, min: 1, max: 12 },
        remind: { type: 'boolean', label: 'Remind me the day before', default: true },
      },
    }),
    entry('harbor', 'Harbour board', '0.4.1', { icon: 'waves', color: '#0e9384', source: 'dev', removable: false, permissions: { network: ['tides.example'] }, view: viewOf('harbor', 'Harbour board', '0.4.1'), lastJobError: 'tides.example took longer than 10 s' }),
    entry('budget-watch', 'Budget watch', '0.2.0', { state: 'disabled', reason: 'It needs a newer version of the module SDK than this Orky has.' }),
    { id: 'mod-qa', name: '@forge-dev/mod-qa', version: '0.3.0', displayName: 'Quality Assurance', source: 'bundled', state: 'legacy', icon: 'shield-check', color: '#10b981' },
  ]
  const settings = { releases: { project: 'acorn', weeks: 4, remind: true }, harbor: {} }
  const releases = [
    { id: 'acorn-2-8', title: 'Acorn 2.8', state: 'next', when: 'Thursday', items: [
      { key: 'ACN-214', title: 'Retry failed payments without charging twice', session: 'acorn::task-ACN-214' }, { key: 'ACN-198', title: 'Show delivery dates at checkout', session: 'acorn::task-ACN-198' }, { key: 'ACN-187', title: 'Let people save a cart for later' }] },
    { id: 'acorn-2-9', title: 'Acorn 2.9', state: 'later', when: 'In three weeks', items: [{ key: 'ACN-221', title: 'Gift cards for part of an order' }, { key: 'ACN-225', title: 'Order again in one step' }] },
    { id: 'acorn-2-7', title: 'Acorn 2.7', state: 'shipped', when: 'Two weeks ago', items: [{ key: 'ACN-172', title: 'Faster product search' }] },
  ]
  const tides = [['High water', '04:12', 3.9], ['Low water', '10:31', 0.8], ['High water', '16:44', 4.1], ['Low water', '22:58', 0.7]].map(([kind, at, height]) => ({ kind, at, height }))
  const notifications = [
    { moduleId: 'releases', key: 'acorn-2-8', kind: 'attention', title: 'Acorn 2.8 ships on Thursday', body: 'Two of its three tickets are still open.', seen: false, createdAt: new Date(world.now - 50 * MIN).toISOString() },
    { moduleId: 'releases', key: 'open', kind: 'badge', title: 'Open tickets', count: 2, label: 'open', seen: false, createdAt: new Date(world.now - 50 * MIN).toISOString() },
  ]
  const tokens = new Map()
  const token = (value) => { const key = randomBytes(12).toString('hex'); tokens.set(key, value); return key }
  const find = id => modules.find(m => m.id === id)
  const removed = id => problem(404, 'module_removed', `module ${id} is not loaded`)

  router.get('/api/modules', () => modules)
  router.post('/api/modules/rescan', () => modules)
  router.get('/api/modules/notifications', () => ({ items: notifications.filter(n => find(n.moduleId)) }))
  router.post('/api/modules/dev', ({ body }) => {
    if (!body.path) return problem(400, 'bad_request', 'path is required')
    return problem(400, 'bad_request', `${body.path} has no forge-module.json`)
  })
  router.delete('/api/modules/dev', () => modules)
  router.post('/api/modules/install/preview', ({ body }) => {
    const spec = body.spec?.trim()
    if (!spec) return problem(400, 'bad_request', 'Write a package name or a folder')
    const name = spec.replace(/(?<=.)@.*$/, '')
    const id = name.split('/').pop().replace(/^forge-mod-|^mod-/, '')
    const preview = { kind: 'v1', name, version: '1.0.0', displayName: `${id[0].toUpperCase()}${id.slice(1).replace(/-/g, ' ')}`, description: 'Shows one page and reads from one site.', spec: `${name}@1.0.0`, banner: false, permissions: [{ kind: 'network', value: 'api.example.com' }, { kind: 'cw', value: 'start' }], trustNote: 'A module runs inside Orky with your permissions. Install only what you trust.' }
    return { token: token({ id, ...preview }), ...preview }
  })
  router.post('/api/modules/install', ({ body }) => {
    const found = tokens.get(body.token)
    if (!found) return problem(409, 'confirmation_required', 'Look at the module again before installing it')
    tokens.delete(body.token)
    const status = entry(found.id, found.displayName, found.version, { name: found.name, view: viewOf(found.id, found.displayName, found.version) })
    bundles[found.id] = { view: `import { h } from 'preact'\nimport { EmptyState } from '@forge-dev/ui'\nexport default { id: 'home', title: ${JSON.stringify(found.displayName)}, component: () => h(EmptyState, { icon: 'i-lucide-package', title: 'Nothing here yet', description: 'This module has just been installed.' }) }\n` }
    settings[found.id] = {}
    modules = [...modules.filter(m => m.id !== found.id), status]
    return { status, modules }
  })

  router.get('/api/modules/:id/view.js', ({ params }) => bundles[params.id]?.view ? js(bundles[params.id].view) : removed(params.id))
  router.get('/api/modules/:id/banner.js', ({ params }) => bundles[params.id]?.banner ? js(bundles[params.id].banner) : removed(params.id))
  router.put('/api/modules/:id/banner', ({ params, body }) => {
    const mod = find(params.id)
    if (!mod?.banner) return removed(params.id)
    mod.banner = { ...mod.banner, enabled: body.enabled === true }
    return mod
  })
  router.get('/api/modules/:id/status', ({ params }) => find(params.id) ?? removed(params.id))
  router.post('/api/modules/:id/reload', ({ params }) => find(params.id) ?? removed(params.id))
  router.get('/api/modules/:id/settings', ({ params }) => settings[params.id] ?? {})
  router.put('/api/modules/:id/settings', ({ params, body }) => {
    const weeks = params.id === 'releases' ? body.weeks : undefined
    if (weeks !== undefined && !(weeks >= 1 && weeks <= 12)) return new Answer(400, { errors: [{ path: 'weeks', message: 'must be between 1 and 12' }] })
    settings[params.id] = { ...settings[params.id], ...body }
    return { ok: true }
  })
  router.post('/api/modules/:id/notifications/seen', ({ params }) => {
    for (const n of notifications) if (n.moduleId === params.id) n.seen = true
    return { ok: true }
  })
  router.get('/api/modules/releases/releases', () => releases)
  router.get('/api/modules/harbor/tides', () => tides)
  router.post('/api/modules/releases/actions/ship/prepare', ({ body }) => {
    const release = releases.find(r => r.id === body.input?.id)
    if (!release) return problem(404, 'not_found', 'No such release')
    return { confirmation: { title: `Ship ${release.title}?`, body: 'This publishes the release to everyone.', items: release.items.map(i => ({ label: i.key, detail: i.title })), confirmLabel: 'Ship it' }, token: token(release.id) }
  })
  router.post('/api/modules/releases/actions/ship', ({ body }) => {
    const release = releases.find(r => r.id === tokens.get(body.token))
    if (!release) return problem(409, 'confirmation_required', 'Ship a release needs a confirmation first')
    tokens.delete(body.token)
    Object.assign(release, { state: 'shipped', when: 'Just now' })
    return { result: { ok: true } }
  })
  router.delete('/api/modules/:id', ({ params }) => {
    if (!find(params.id)?.removable) return problem(400, 'bad_request', `${params.id} is not installed in Orky's folder`)
    return modules = modules.filter(m => m.id !== params.id)
  })
}

/* ── qa-pilot ── */

function qaRoutes(router, world) {
  const ago = ms => new Date(world.now - ms).toISOString()
  const oid = n => String(n).repeat(40).slice(0, 40)
  const evidence = oid('b41c7')
  const pull = (number, title, author, branch, ms, [files, added, deleted], gates, checks, findings) => {
    const sha = oid(number)
    const short = sha.slice(0, 7)
    const decision = { version: 1, decision: 'escalate', sha, gates, diff: { files, added, removed: deleted }, checks, findings, evidence: `https://github.com/tidewater-studio/acorn/raw/${evidence}/pr-${number}/${short}/` }
    return {
      number, title, url: `https://github.com/tidewater-studio/acorn/pull/${number}`, updatedAt: ago(ms), headRefOid: sha, headRefName: branch, author: { login: author }, additions: added, deletions: deleted, changedFiles: files,
      comments: [{ author: { login: 'github-actions' }, body: `A person has to look at this one.\n\n<!-- qa-pilot:decision\n${JSON.stringify(decision)}\n-->` }],
    }
  }
  const change = (name, percent, zone) => ({ name, expected: `artifacts/${name}-before.png`, actual: `artifacts/${name}-after.png`, ai: 'The delivery date moved above the total.', change: { pixels: 18240, percent, zone }, elements: ['summary', 'delivery date'] })
  const open = {
    acorn: [
      pull(412, 'Show delivery dates at checkout', 'you', 'task/ACN-198', 2 * HOUR, [6, 475, 34], [{ id: 'visual', reason: 'The checkout looks different from the approved picture' }, { id: 'paths', reason: 'It changes files under services/shipping' }],
        { unit: 'pass', journeys: 'pass', visual: 'fail', accessibility: 'warn' },
        [{ check: 'visual', kind: 'changed', message: 'The order summary changed', journey: 'checkout', images: [change('checkout-summary', 6.4, 'right column')] }, { check: 'accessibility', kind: 'contrast', message: 'The date text has a contrast of 4.1, and 4.5 is needed', file: 'apps/web/src/checkout/DeliveryDate.tsx', severity: 'moderate' }]),
      pull(431, 'Group cart lines by seller', 'teo', 'cart-by-seller', 5 * HOUR, [11, 302, 88], [{ id: 'size', reason: 'It changes how the cart adds up money' }], { unit: 'pass', journeys: 'pass', visual: 'pass', accessibility: 'pass' }, []),
    ],
    lighthouse: [], tidepool: [], mapmaker: [],
  }
  const picture = kind => new URL(`./checkout-${kind}.png`, import.meta.url)
  const print = data => ({ exitCode: 0, output: typeof data === 'string' ? data : JSON.stringify(data) })
  const actions = {
    'list-escalations': ({ list }) => print(list),
    'get-decision': ({ pr }) => pr ? print(pr) : { exitCode: 1, output: 'GraphQL: Could not resolve to a PullRequest' },
    'get-evidence': ({ params }) => {
      const file = picture(/before/.test(params.PATH) ? 'before' : 'after')
      return existsSync(file) ? print(readFileSync(file).toString('base64')) : { exitCode: 1, output: 'gh: Not Found (HTTP 404)' }
    },
    'week-stats': ({ project, list }) => print([...list.map(p => ({ number: p.number, labels: [{ name: 'qa:needs-human' }] })), ...Array.from({ length: { acorn: 17, lighthouse: 6, tidepool: 4, mapmaker: 1 }[project] ?? 0 }, (_, i) => ({ number: 380 + i, labels: [{ name: i % 9 === 4 ? 'qa:blocked' : 'qa:auto' }] }))]),
    approve: ({ project, list, pr }) => { open[project] = list.filter(p => p !== pr); return print('') },
    'request-changes': () => print(''),
  }
  const logs = []
  const run = ({ params, body }) => {
    const action = actions[params.action]
    if (params.module !== 'mod-qa' || !action) return refuse(404, `No action ${params.module}/${params.action}`)
    const project = body.cwProject ?? 'acorn'
    const list = open[project] ??= []
    const out = action({ project, list, params: body.params ?? {}, pr: list.find(p => String(p.number) === String(body.params?.PR)) })
    logs.unshift({ id: String(logs.length + 1), projectId: null, moduleId: params.module, actionId: params.action, command: 'gh', exitCode: out.exitCode, startedAt: new Date().toISOString(), finishedAt: new Date().toISOString() })
    return out
  }
  router.post('/api/actions/:module/:action', run)
  router.post('/api/actions/:module/:action/stream', (request) => {
    const out = run(request)
    return out instanceof Answer ? out : new Answer(200, `event: start\ndata: {}\n\nevent: output\ndata: ${JSON.stringify({ chunk: out.output })}\n\nevent: done\ndata: ${JSON.stringify({ exitCode: out.exitCode, timedOut: false })}\n\n`, 'text/event-stream')
  })
  router.get('/api/actions', () => [])
  router.get('/api/action-logs', () => logs)
}

export default function modules(router, world) {
  moduleRoutes(router, world)
  qaRoutes(router, world)
}
