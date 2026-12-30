import { HOME } from './data.mjs'
import { Answer, refuse } from './router.mjs'

// Skills, plugins and their catalogs, Kioku's brains, and Liveframe's frames.

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR
const copy = value => structuredClone(value)

/* ── Skills and plugins ── */

const skillText = (name, description, body) => `---\nname: ${name}\ndescription: ${description}\n---\n\n${body}\n`
const readSkill = (content) => {
  const [, head = '', body = content] = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(content) ?? []
  return { frontmatter: Object.fromEntries(head.split('\n').filter(l => l.includes(':')).map(l => [l.slice(0, l.indexOf(':')).trim(), l.slice(l.indexOf(':') + 1).trim()])), body: body.trimStart() }
}

const SKILLS = [
  ['global', 'global', 'plain-writing', 'Write replies, pull requests and docs in short, plain sentences.', '# Plain writing\n\n1. Say the result first.\n2. One idea per sentence.\n3. Name the file, not "the code".\n\nRead the draft once more and cut what the reader already knows.', {}],
  ['account', 'studio', 'pull-request', 'Open a pull request the way the studio reviews them. Use when a task is ready.', '# Pull request\n\nBefore opening one:\n\n- Run `pnpm test` and paste the last line.\n- Rebase on the base branch.\n- Keep it under 400 changed lines, or split it.\n\n## Description\n\nFollow [the template](references/template.md). Add a screenshot when a page changes.', { 'template.md': '## What changes\n\n## Why\n\n## How to check it\n\n1. \n' }],
  ['account', 'studio', 'incident-notes', 'Write the notes of an incident from its timeline, with causes and next steps.', '# Incident notes\n\nCollect the timeline first. Then write:\n\n1. What people saw, and for how long.\n2. The cause, in one paragraph.\n3. What changes so it does not happen again, each with an owner.', {}],
  ['account', 'personal', 'release-notes', 'Turn merged pull requests into notes for the app store.', '# Release notes\n\nRead the merged pull requests since the last tag. Keep only what a person using the app will notice.\n\nThree lines at most, newest first.', { 'examples.md': '- Saved spots now open without a signal.\n- The tide chart loads twice as fast.\n' }],
  ['project', 'acorn', 'checkout-tests', 'How to test the checkout: test cards, the slow bank and the order replay.', '# Checkout tests\n\n| Card | What happens |\n| --- | --- |\n| ends in 4242 | goes through |\n| ends in 0341 | the bank takes 12 seconds |\n| ends in 0002 | declined |\n\nReplay an order with `pnpm replay <order>`. It never touches the live bank.', { 'orders.md': '10482: charged twice in October, the case to replay.\n10511: paid with a gift card and a normal card.\n' }],
  ['project', 'acorn', 'add-a-language', 'Add a language to the shop, from the strings to the date formats.', '# Add a language\n\n1. Copy `packages/i18n/en.json`.\n2. Add the locale to `locales.ts`.\n3. Check the checkout at 320 px, where long words break first.', {}],
  ['project', 'tidepool', 'offline-check', 'Check that a screen works without a signal before it ships.', '# Offline check\n\nTurn on flight mode, open the screen from a cold start, and write down what is missing. A forecast must say how old it is.', {}],
]

const REPO = 'tidewater-studio/agent-kit'
const PLUGINS = now => [
  {
    id: 'agent-kit@tidewater', name: 'agent-kit', marketplace: 'tidewater', description: 'The way the studio plans, reviews and ships, as skills and commands.', repo: REPO, contributing: true, projectSkills: ['add-a-skill'], project: 'lighthouse',
    installs: [
      { scope: 'account', scopeRef: 'studio', version: '2.4.0', enabled: true, latest: '2.5.1', update: true, lastUpdated: new Date(now - 19 * DAY).toISOString() },
      { scope: 'account', scopeRef: 'personal', version: '2.5.1', enabled: true, latest: '2.5.1', update: false, lastUpdated: new Date(now - 3 * DAY).toISOString() },
    ],
    skills: [
      { name: 'plan', description: 'Turn a ticket into a short plan before any code.', command: '/agent-kit:plan', argumentHint: '[ticket]' },
      { name: 'second-look', description: 'Read a change again as if someone else wrote it.', command: '/agent-kit:second-look', argumentHint: '[pull request]' },
      { name: 'house-style', description: 'The words and shapes the studio uses. Loaded on its own when a page changes.' },
    ],
    commands: [{ name: '/standup', description: 'What changed since yesterday, in five lines.' }],
  },
  {
    id: 'kioku@kioku', name: 'kioku', marketplace: 'kioku', description: 'Shared memory for agents: decisions, playbooks and lessons kept as pages.', repo: 'kioku-tools/kioku', contributing: false, projectSkills: [],
    installs: [{ scope: 'account', scopeRef: 'studio', version: '1.8.2', enabled: true, latest: '1.8.2', update: false, lastUpdated: new Date(now - 6 * DAY).toISOString() }],
    skills: [{ name: 'kioku', description: 'Read and save memory from the brains of this session.', command: '/kioku:kioku', argumentHint: '[what to remember]' }],
    commands: [{ name: '/kioku-evolve', description: 'Go over the saved pages and propose better ones.' }],
  },
  {
    id: 'chart-room@open-harbor', name: 'chart-room', marketplace: 'open-harbor', description: 'Clear charts from a table of numbers.', repo: 'open-harbor/plugins', contributing: false, projectSkills: [],
    installs: [{ scope: 'account', scopeRef: 'personal', version: '0.9.3', enabled: false, latest: '0.9.3', update: false, lastUpdated: new Date(now - 32 * DAY).toISOString() }],
    skills: [{ name: 'chart', description: 'Pick the right chart and draw it.', command: '/chart-room:chart', argumentHint: '[file]' }],
    commands: [],
  },
].map(p => ({ ...p, installs: p.installs.map(i => ({ ...i, installPath: `${HOME}/.cw/accounts/${i.scopeRef}/plugins/cache/${p.marketplace}/${p.name}/${i.version}` })), skills: p.skills.map(s => ({ ...s, path: `skills/${s.name}` })) }))

const at = (scopeRef) => ({ scope: 'account', scopeRef })
const MARKETPLACES = [
  { name: 'tidewater', source: REPO, scopes: [at('studio'), at('personal')], plugins: [['agent-kit', 'The way the studio plans, reviews and ships, as skills and commands.', 'workflow'], ['page-audit', 'Checks a page for contrast, focus order and slow images.', 'quality']] },
  { name: 'kioku', source: 'kioku-tools/kioku', scopes: [at('studio')], plugins: [['kioku', 'Shared memory for agents: decisions, playbooks and lessons kept as pages.', 'memory']] },
  { name: 'open-harbor', source: 'open-harbor/plugins', scopes: [at('personal')], plugins: [['chart-room', 'Clear charts from a table of numbers.', 'data'], ['map-lint', 'Finds broken geometry in map files.', 'data'], ['tide-tables', 'Tide times for a harbour, as a tool.', 'tools']] },
].map(m => ({ ...m, plugins: m.plugins.map(([name, description, category]) => ({ id: `${name}@${m.name}`, name, description, category })) }))

const EXPLORE = [
  ['test-first', 'open-harbor/skills', 48210], ['accessible-forms', 'open-harbor/skills', 31754], ['postgres-indexes', 'northpier/db-skills', 22908], ['commit-messages', 'northpier/skills', 19040],
  ['offline-first', 'northpier/mobile-skills', 12466], ['map-projections', 'open-harbor/geo', 6120], ['svg-icons', 'open-harbor/design', 5377],
]

function skillRoutes(router, world, cw) {
  const skills = SKILLS.map(([scope, scopeRef, name, description, body, references]) => ({ scope, scopeRef, dirName: name, content: skillText(name, description, body), references: { ...references } }))
  let plugins = PLUGINS(world.now)
  const marketplaces = copy(MARKETPLACES)
  const refOf = (scope, ref) => scope === 'global' ? 'global' : ref
  const find = (scope, ref, name) => skills.find(s => s.scope === scope && s.scopeRef === ref && s.dirName === name)
  const missing = () => refuse(404, 'Skill not found')

  router.get('/api/skills', () => skills.map((s) => {
    const { frontmatter } = readSkill(s.content)
    return { name: frontmatter.name ?? s.dirName, dirName: s.dirName, scope: s.scope, scopeRef: s.scopeRef, description: frontmatter.description ?? '', hasReferences: Object.keys(s.references).length > 0 }
  }))
  router.post('/api/skills', ({ body }) => {
    const ref = refOf(body.scope, body.scopeRef)
    if (find(body.scope, ref, body.name)) return refuse(409, 'Skill already exists')
    skills.push({ scope: body.scope, scopeRef: ref, dirName: body.name, content: body.content, references: {} })
    return { ok: true, dir: `${HOME}/.claude/skills/${body.name}` }
  })
  router.post('/api/skills/copy', ({ body: { from, to } }) => {
    const source = find(from.scope, refOf(from.scope, from.scopeRef), from.name)
    const ref = refOf(to.scope, to.scopeRef)
    if (!source) return missing()
    if (find(to.scope, ref, from.name)) return refuse(409, `${from.name} already exists in ${ref}`)
    skills.push({ ...copy(source), scope: to.scope, scopeRef: ref })
    return { ok: true }
  })
  router.get('/api/skills/explore', ({ query }) => {
    const q = (query.get('q') ?? '').toLowerCase()
    return { results: EXPLORE.filter(([name, repo]) => `${name} ${repo}`.includes(q)).map(([name, repo, installs]) => ({ name, slug: `${repo}/${name}`, skillId: name, installs, source: 'skills.sh', url: `https://skills.sh/${repo}/${name}`, repo })) }
  })
  router.post('/api/skills/install', ({ body }) => {
    const ref = refOf(body.scope, body.scopeRef)
    if (find(body.scope, ref, body.skill)) return refuse(500, `Failed to install skill: ${body.skill} is already there`)
    skills.push({ scope: body.scope, scopeRef: ref, dirName: body.skill, content: skillText(body.skill, `From ${body.repo}.`, `# ${body.skill}\n\nInstalled from ${body.repo}.`), references: {} })
    return { ok: true }
  })

  router.get('/api/skills/plugins', () => plugins)
  router.get('/api/skills/marketplaces', () => marketplaces)
  router.post('/api/skills/marketplaces', ({ body }) => {
    const source = body.source?.trim()
    if (!source) return refuse(400, 'A GitHub repo, URL or path is required')
    if (!marketplaces.some(m => m.source === source)) marketplaces.push({ name: source.split('/').pop(), source, scopes: [at(body.account)], plugins: [] })
    return { ok: true }
  })
  router.get('/api/skills/plugins/find', ({ query }) => {
    const q = (query.get('q') ?? '').trim()
    const all = marketplaces.flatMap(m => m.plugins.map(p => ({ ...p, marketplace: m.name, source: m.source, known: true })))
    if (!q) return { query: 'all', plugins: all }
    const repo = /^(?:https:\/\/github\.com\/)?([\w.-]+\/[\w.-]+)/.exec(q)?.[1]
    if (repo) {
      const known = all.filter(p => p.source === repo)
      const name = repo.split('/')[1]
      return { query: 'repo', repo, plugins: known.length ? known : [{ id: `${name}@${name}`, name, description: `Plugins from ${repo}.`, marketplace: name, source: repo, known: false }] }
    }
    const words = q.toLowerCase().replace(/^\/plugin\s+install\s+/, '').split(/[\s@]+/)
    const found = all.filter(p => words.every(w => `${p.name} ${p.marketplace} ${p.description}`.toLowerCase().includes(w)))
    return { query: q.includes('@') ? 'id' : 'name', plugins: found, ...(found.length ? {} : { note: `Nothing called ${q} in the lists your accounts know or on GitHub.` }) }
  })
  router.post('/api/skills/plugins/install', ({ body: { id = '', account } }) => {
    if (!world.accounts.includes(account)) return refuse(404, 'Unknown account')
    const [name, marketplace] = id.split('@')
    const listed = marketplaces.find(m => m.name === marketplace)?.plugins.find(p => p.id === id)
    let plugin = plugins.find(p => p.id === id)
    if (!plugin) plugins.push(plugin = { id, name, marketplace, description: listed?.description ?? '', installs: [], skills: [{ name, description: listed?.description ?? '', path: `skills/${name}`, command: `/${name}:${name}` }], commands: [], contributing: false, projectSkills: [] })
    const version = plugin.installs[0]?.latest ?? '1.0.0'
    if (!plugin.installs.some(i => i.scopeRef === account)) plugin.installs.push({ scope: 'account', scopeRef: account, version, enabled: true, latest: version, update: false, lastUpdated: new Date().toISOString(), installPath: `${HOME}/.cw/accounts/${account}/plugins/cache/${marketplace}/${name}/${version}` })
    return { ok: true }
  })
  const installed = ({ params, body }) => plugins.find(p => p.id === params.id)?.installs.find(i => i.scope === body.scope && i.scopeRef === refOf(body.scope, body.scopeRef))
  router.post('/api/skills/plugins/:id/update', (request) => {
    const install = installed(request)
    if (!install) return refuse(404, `${request.params.id} is not installed there`)
    Object.assign(install, { version: install.latest ?? install.version, update: false, lastUpdated: new Date().toISOString() })
    return { ok: true, version: install.version }
  })
  router.post('/api/skills/plugins/:id/uninstall', (request) => {
    const install = installed(request)
    if (!install) return refuse(404, `${request.params.id} is not installed there`)
    for (const p of plugins) p.installs = p.installs.filter(i => i !== install)
    plugins = plugins.filter(p => p.installs.length)
    return { ok: true }
  })
  router.get('/api/skills/plugins/:id/skills/:name', ({ params }) => {
    const skill = plugins.find(p => p.id === params.id)?.skills.find(s => s.name === params.name)
    if (!skill) return missing()
    return { name: skill.name, scope: 'global', scopeRef: params.id, frontmatter: { name: skill.name, description: skill.description }, body: `# ${skill.name[0].toUpperCase()}${skill.name.slice(1).replace(/-/g, ' ')}\n\n${skill.description}\n\n1. Read the ticket and the files it names.\n2. Write down what will change and what will not.\n3. Ask only what the ticket leaves open.`, references: [] }
  })

  for (const [path, scope] of [['/api/skills/global', 'global'], ['/api/skills/account/:ref', 'account'], ['/api/skills/project/:ref', 'project']]) {
    const on = run => (request) => {
      const skill = find(scope, refOf(scope, request.params.ref), request.params.name)
      return skill ? run(skill, request) ?? { ok: true } : missing()
    }
    router.get(`${path}/:name`, on(s => ({ name: s.dirName, scope: s.scope, scopeRef: s.scopeRef, ...readSkill(s.content), references: Object.entries(s.references).map(([name, content]) => ({ name, content })) })))
    router.put(`${path}/:name`, on((s, { body }) => { s.content = body.content }))
    router.delete(`${path}/:name`, on((s) => { skills.splice(skills.indexOf(s), 1) }))
    router.put(`${path}/:name/references/:file`, on((s, { params, body }) => { s.references[params.file] = body.content }))
    router.delete(`${path}/:name/references/:file`, on((s, { params }) => { delete s.references[params.file] }))
  }
}

/* ── Kioku ── */

function kiokuRoutes(router, world, cw) {
  const ago = ms => new Date(world.now - ms).toISOString()
  const brain = (key, tier, kinds, namespaces, touched, more = {}) => ({
    key, name: key.split('/').pop(), tier, folder: `${HOME}/.kioku/brains/${key}`, onDisk: true, remote: `https://github.com/${key}`, personal: tier === 'personal',
    pages: Object.values(kinds).reduce((a, b) => a + b, 0), kinds, namespaces, touched, ...more,
  })
  const status = {
    installed: true, version: '1.8.2', viewer: null,
    brains: [
      brain('sam/notes', 'personal', { memory: 31, knowledge: 12, rule: 4 }, ['tools', 'writing', 'weather'], ago(3 * HOUR)),
      brain('tidewater-studio/handbook', 'team', { knowledge: 46, rule: 17, memory: 22, log: 6 }, ['reviews', 'releases', 'incidents'], ago(26 * HOUR)),
      brain('tidewater-studio/acorn-brain', 'project', { knowledge: 28, memory: 19, rule: 5 }, ['checkout', 'shipping', 'data'], ago(48 * MIN)),
      brain('tidewater-studio/lighthouse-brain', 'project', { knowledge: 14, memory: 9, rule: 2 }, ['status-page', 'incidents'], ago(22 * HOUR)),
    ],
    projects: {
      acorn: [{ name: 'notes', tier: 'personal' }, { name: 'acorn-brain', tier: 'project' }, { name: 'handbook', tier: 'team' }],
      lighthouse: [{ name: 'notes', tier: 'personal' }, { name: 'lighthouse-brain', tier: 'project' }, { name: 'handbook', tier: 'team' }],
      tidepool: [{ name: 'notes', tier: 'personal' }],
      mapmaker: [{ name: 'notes', tier: 'personal' }],
    },
    activity: [
      ['save', 'Retries reuse the first key', 'knowledge/decisions/retries-reuse-the-first-key.md', 48 * MIN, 'Mara', 'acorn-brain'],
      ['update', 'Test cards and the slow bank', 'knowledge/playbooks/test-cards.md', 2 * HOUR, 'Teo', 'acorn-brain'],
      ['save', 'Ask before changing a chart colour', 'memory/instincts/ask-before-chart-colours.md', 3 * HOUR, null, 'notes'],
      ['save', 'Why the timeline reads newest first', 'knowledge/decisions/timeline-order.md', 22 * HOUR, 'Mara', 'lighthouse-brain'],
      ['update', 'How we answer a review', 'knowledge/playbooks/answer-a-review.md', 26 * HOUR, 'Teo', 'handbook'],
      ['save', 'Holidays move the delivery date', 'memory/holidays-move-the-date.md', 2 * DAY, null, 'acorn-brain'],
      ['save', 'Forecasts must say how old they are', 'memory/forecasts-say-their-age.md', 3 * DAY, null, 'notes'],
    ].map(([verb, title, path, ms, author, name]) => ({ verb, title, path, date: ago(ms), author, brain: name })),
  }
  const byKey = key => status.brains.find(b => b.key === key || b.name === key)
  const release = (version, prerelease, ms, notes) => ({ version, prerelease, date: ago(ms), notes, notesUrl: `https://github.com/kioku-tools/kioku/releases/tag/v${version}`, install: `kioku update ${version}` })
  const stable = release('1.8.2', false, 12 * DAY, 'Faster search in large brains. Pages keep their history when they move.')
  const next = release('2.0.0-beta.3', true, 4 * DAY, 'Search by meaning. A page can link to the code it talks about.')
  const labs = [
    { name: 'dreams', title: 'Nightly review', about: 'Reads the day once at night and proposes pages worth keeping.', enabled: true, settings: { hour: 3 }, toggle: 'kioku config set labs.dreams.enabled false', set: { hour: 'kioku config set labs.dreams.hour 3' } },
    { name: 'graph', title: 'Page graph', about: 'Shows how pages link to each other in the viewer.', enabled: false, toggle: 'kioku config set labs.graph.enabled true' },
  ]
  const update = (version, done) => ({ status: done ? 'updated' : 'available', version, was: status.version, agents: [{ host: 'claude-code', name: 'Claude Code', from: '1.8.2', to: version, changed: version !== '1.8.2', error: null }], finishError: null, command: `kioku update ${version}${done ? '' : ' --check'}`, ...(done ? {} : { install: `kioku update ${version}` }) })

  router.get('/api/kioku/status', () => status)
  router.post('/api/kioku/pages', ({ body }) => {
    const to = byKey(body.brain)
    if (!to) return refuse(404, `no brain ${body.brain}`)
    if (!body.title?.trim() || !body.summary?.trim() || !body.body?.trim()) return refuse(400, 'brain, type, title, summary and body are required')
    if (!body.namespace && to.namespaces.length) return { status: 'namespace', namespaces: to.namespaces.map(namespace => ({ namespace, summary: null })) }
    if (!body.create) {
      const like = status.activity.filter(w => w.brain === to.name && body.title.toLowerCase().split(/\s+/).some(word => word.length > 5 && w.title.toLowerCase().includes(word)))
      if (like.length) return { status: 'similar', similar: like.map(w => ({ brain: w.brain, path: w.path, title: w.title, summary: null })) }
    }
    const kind = ['memory', 'instinct'].includes(body.type) ? 'memory' : body.type === 'rule' ? 'rule' : 'knowledge'
    const path = `${kind}/${body.namespace}/${body.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md`
    const date = new Date().toISOString()
    to.kinds[kind] = (to.kinds[kind] ?? 0) + 1
    Object.assign(to, { pages: to.pages + 1, touched: date })
    status.activity.unshift({ verb: 'save', title: body.title, path, date, author: null, brain: to.name })
    return new Answer(201, { status: 'done', brain: to.name, path, publication: 'pushed' })
  })
  router.post('/api/kioku/brains', ({ body }) => {
    const repo = body.repo?.trim()
    if (!repo?.includes('/')) return refuse(400, 'write the repository as owner/name')
    status.brains.push(brain(repo, body.tier || 'project', {}, [], null, { remote: undefined }))
    return new Answer(201, { ok: true })
  })
  router.post('/api/kioku/areas', ({ body }) => {
    const to = byKey(body.brain)
    if (!to) return refuse(404, `no brain ${body.brain}`)
    to.namespaces.push(body.area)
    return new Answer(201, { ok: true })
  })
  router.post('/api/kioku/link', ({ body }) => {
    const chain = [byKey(body.brain), byKey(body.team)].filter(Boolean).map(b => ({ name: b.name, tier: b.tier }))
    status.projects[body.project] = [{ name: 'notes', tier: 'personal' }, ...chain]
    return { ok: true }
  })
  router.post('/api/kioku/publish', ({ body }) => {
    if (body.understood !== true) return refuse(400, 'publishing needs the warning accepted')
    const to = byKey(body.brain)
    if (to) to.remote = `https://github.com/${body.to || to.key}`
    return { ok: true }
  })
  router.post('/api/kioku/remember', ({ body }) => {
    const session = cw.sessions.get(`${body.project}::${body.sessionDir}`)
    if (!session || !cw.isClaude(session)) return refuse(400, "only Claude Code sessions have kioku's skill")
    if (!cw.live(session)) return refuse(409, 'the session has no live terminal')
    cw.reply(`${body.project}::${body.sessionDir}`, `Remember this: ${body.text}`)
    return { ok: true }
  })
  router.post('/api/kioku/viewer', () => ({ address: status.viewer = '/api/kioku/viewer' }))
  router.get('/api/kioku/viewer', () => new Answer(200, `<!doctype html><title>Kioku</title><body style="font:16px system-ui;margin:48px auto;max-width:640px"><h1>Recent pages</h1>${status.activity.map(w => `<p><b>${w.title.replace(/</g, '&lt;')}</b><br>${w.brain}, ${w.path.replace(/</g, '&lt;')}</p>`).join('')}`, 'text/html; charset=utf-8'))
  router.delete('/api/kioku/viewer', () => { status.viewer = null; return { ok: true } })
  router.get('/api/kioku/releases', () => ({
    installed: status.version, stable, stableAction: status.version === stable.version ? null : 'back', prereleases: status.version === next.version ? [] : [next],
    mismatches: status.version.startsWith('1.') ? [] : [{ scope: 'account', scopeRef: 'studio', plugin: 'kioku@kioku', version: '1.8.2', fix: { kind: 'plugin', command: 'claude plugin update kioku@kioku' } }],
    command: 'gh api repos/kioku-tools/kioku/releases', error: null,
  }))
  router.post('/api/kioku/update/check', ({ body }) => update(body.version, false))
  router.post('/api/kioku/update', ({ body }) => { const done = update(body.version, true); status.version = body.version; return done })
  router.get('/api/kioku/labs', () => ({ labs, command: 'kioku labs list' }))
  router.post('/api/kioku/labs/:name', ({ params, body }) => {
    const lab = labs.find(l => l.name === params.name)
    if (!lab) return refuse(404, `no lab ${params.name}`)
    Object.assign(lab, { enabled: body.enabled, toggle: `kioku config set labs.${lab.name}.enabled ${!body.enabled}` })
    return { labs, command: 'kioku labs list' }
  })
}

/* ── Liveframe ── */

function liveframeRoutes(router) {
  const root = `${HOME}/liveframe`
  const frame = (project, name, kind = 'prototype') => ({ project, frame: name, dir: `${root}/${project}/${name}`, key: `${project}/${name}`, kind, branch: 'main', url: `https://liveframe.example/${project}/${name}` })
  const frames = [frame('acorn', 'foundation', 'foundation'), frame('acorn', 'checkout-one-page'), frame('acorn', 'delivery-date'), frame('lighthouse', 'incident-timeline'), frame('tidepool', 'saved-spots')]
  const add = (project, name) => {
    if (!project || !name) return refuse(400, 'project and name are required')
    if (frames.some(f => f.project === project && f.frame === name)) return refuse(409, `${project}/${name} is already on this machine`)
    frames.push(frame(project, name))
    return new Answer(201, frames.at(-1))
  }
  router.get('/api/liveframe/status', () => ({ account: 'studio', installed: true, signedIn: true, api: 'https://liveframe.example', root }))
  router.get('/api/liveframe/frames', () => frames)
  router.post('/api/liveframe/frames', ({ body }) => add(body.project?.trim(), body.name?.trim()))
  router.post('/api/liveframe/pull', ({ body }) => add(...(body.target ?? '').trim().split('/')))
  router.post('/api/liveframe/frames/:project/:frame/push', ({ params }) => ({ url: `https://liveframe.example/${params.project}/${params.frame}` }))
}

export default function library(router, world, cw) {
  skillRoutes(router, world, cw)
  kiokuRoutes(router, world, cw)
  liveframeRoutes(router)
}
