import { randomBytes } from 'node:crypto'
import { Answer, refuse } from './router.mjs'
import { HOME, nextOid } from './data.mjs'
import { DemoShell, drawScreen, plain } from './screen.mjs'

// /api/cw over the invented day: reads answer from memory, writes change it and the agents carry on.

const STEP_MS = 1600
const names = text => text.trim().split(/\s+/).slice(0, 5).join('-').toLowerCase().replace(/[^a-z0-9-]/g, '')

export function createCw(world, { calm = false } = {}) {
  const { sessions } = world
  const keyOf = (project, dir) => `${project}::${dir}`
  const find = ({ project, dir }) => sessions.get(keyOf(project, dir))
  const live = s => Boolean(s?.state && s.state.state !== 'exited')
  const isClaude = s => (s.cw.harness ?? 'claude') === 'claude'

  /* ── Terminals ── */

  // the open terminal views of each session, each with its own width
  const terminals = new Map()
  const shells = new Map()
  const limitsOf = (s) => {
    const windows = world.usage.find(u => u.account === s.cw.account && u.harness === 'claude')?.windows ?? []
    return windows.filter(w => !w.scope).map(w => `${w.label.replace(' ', '')}:${w.percent}%`).join(' ')
  }
  const draw = (s, width) => drawScreen(s, { width, limits: limitsOf(s), now: calm ? world.now : Date.now() })
  const show = (s, view) => view.send({ type: 'output', data: `\x1b[?25l\x1b[2J\x1b[3J\x1b[H${draw(s, view.cols).replace(/\n/g, '\r\n')}` })
  const redraw = (key) => {
    const s = sessions.get(key)
    if (s) for (const view of terminals.get(key) ?? []) show(s, view)
  }

  /* ── Agents ── */

  const timers = new Map()
  let ids = 0
  const say = (s, role, a, b) => s.items.push({ id: `live-${++ids}:0`, role, ...(role === 'tool' ? { tool: a, ...(b ? { target: b } : {}) } : { text: a }), at: Date.now() })
  const setState = (key, state, more = {}) => {
    const s = sessions.get(key)
    if (!s) return
    s.state = { state, confidence: 1, since: Date.now(), source: isClaude(s) ? 'hook' : 'local', ...more }
    redraw(key)
  }
  const stop = (key) => { for (const t of timers.get(key) ?? []) clearTimeout(t); timers.delete(key) }
  const later = (key, ms, run) => {
    const t = setTimeout(() => { if (sessions.has(key)) { run(sessions.get(key)); redraw(key) } }, ms)
    timers.set(key, [...(timers.get(key) ?? []), t])
  }
  const use = (s, tool, target) => { s.subagents.main = { tool: { name: tool, ...(target ? { target } : {}) } }; say(s, 'tool', tool, target) }

  // works through a few tools, says something and waits
  function work(key, answer, steps = [['Read', 'README.md'], ['Edit', 'index.ts'], ['Bash', 'pnpm test']]) {
    stop(key)
    setState(key, 'working')
    steps.forEach(([tool, target], i) => later(key, STEP_MS * (i + 0.6), s => {
      use(s, tool, target)
      s.metrics = { context: Math.min(96, s.metrics.context + 1), tokens: s.metrics.tokens + 2100, cost: s.metrics.cost + 0.07 }
    }))
    later(key, STEP_MS * (steps.length + 1), (s) => {
      for (const a of s.subagents.agents) if (a.state !== 'done') Object.assign(a, { state: 'done', tool: null, endedAt: Date.now() })
      s.subagents.main = null
      say(s, 'agent', s.after ?? answer)
      delete s.after
      setState(key, 'waiting')
    })
  }

  const filesOf = s => (s.files.length ? s.files.slice(0, 2).map(f => ['Edit', f[0].split('/').pop()]) : [['Read', 'README.md']])

  function reply(key, text) {
    const s = sessions.get(key)
    s.typed = ''
    say(s, 'user', text)
    work(key, 'Done. I changed what you asked for, ran the tests, and they pass.\n\nTell me if you want it another way.', [...filesOf(s), ['Bash', 'pnpm test']])
  }

  function answered(key, label) {
    const s = sessions.get(key)
    s.ask.shift()
    if (s.ask.length) {
      say(s, 'user', label)
      say(s, 'tool', 'AskUserQuestion')
      return setState(key, 'permission', { permission: { tool: 'AskUserQuestion' } })
    }
    work(key, 'Done.', filesOf(s))
  }

  function permit(key, answer) {
    const s = sessions.get(key)
    if (answer !== 'deny') return answered(key)
    s.ask.shift()
    delete s.after
    say(s, 'agent', 'I did not run it. What should I do instead?')
    setState(key, 'waiting')
  }

  const ANSWERS = ['allow', 'allow-session', 'deny']
  function pick(key, index) {
    const ask = sessions.get(key).ask[0]
    if (ask.kind === 'permission') permit(key, ANSWERS[index])
    else if (!ask.options[index].typed) answered(key, ask.options[index].label)
  }

  function type(key, data) {
    const s = sessions.get(key)
    const ask = s.state?.state === 'permission' ? s.ask[0] : null
    if (ask) {
      const digit = /^[1-9]$/.test(data) ? Number(data) - 1 : -1
      ask.selected ??= 0
      if (data === '\x1b[A' || data === '\x1b[B') ask.selected = Math.max(0, Math.min(ask.options.length - 1, ask.selected + (data === '\x1b[A' ? -1 : 1)))
      else if (data === '\r') return pick(key, ask.selected)
      else if (data === '\x1b' && ask.kind === 'permission') return permit(key, 'deny')
      else if (digit >= 0 && digit < ask.options.length) return pick(key, digit)
      return redraw(key)
    }
    if (data === '\x1b' && s.state?.state === 'working') { stop(key); s.subagents.main = null; return setState(key, 'waiting') }
    for (const ch of data.startsWith('\x1b') ? '' : data) {
      if (ch === '\r') { if (s.typed?.trim()) return reply(key, s.typed.trim()) }
      else if (ch === '\x7f') s.typed = (s.typed ?? '').slice(0, -1)
      else if (ch === '\x03') s.typed = ''
      else if (ch >= ' ') s.typed = (s.typed ?? '') + ch
    }
    redraw(key)
  }

  function kill(key) {
    const s = sessions.get(key)
    stop(key)
    if (s) { s.state = null; s.launched = null; s.typed = '' }
    for (const view of terminals.get(key) ?? []) { view.send({ type: 'exit', code: 0 }); view.close(4404) }
    terminals.delete(key)
  }

  function launch(key) {
    const s = sessions.get(key)
    if (live(s)) return true
    s.cw.last_opened = new Date().toISOString()
    s.cw.opens++
    s.launched = s.disabledMcps
    if (s.fresh) {
      delete s.fresh
      if (s.cw.type === 'general') { setState(key, 'idle'); later(key, 700, () => setState(key, 'waiting')) }
      else if (s.cw.type === 'login') {
        setState(key, 'waiting')
        later(key, 6000, () => connect(s.cw.account, s.cw.harness))
      } else work(key, s.cw.type === 'review' ? 'I read the whole change. It is small and clear, and the tests cover it.\n\nI found nothing that must change before it goes in.' : 'The first version is ready and its tests pass. Have a look and tell me what to change.', [['Read', 'README.md'], ['Grep', '"export"'], ['Edit', 'index.ts'], ['Bash', 'pnpm test']])
    } else { setState(key, 'idle'); later(key, 700, () => setState(key, 'waiting')) }
    return false
  }

  const connect = (account, harness) => {
    const cell = world.doctor.accounts.find(a => a.name === account)?.harnesses.find(h => h.harness === harness)
    if (cell) cell.status = 'connected'
  }

  // the day goes on: working agents move from tool to tool
  const BUSY = [['Read', 'index.ts'], ['Grep', '"export"'], ['Edit', 'estimate.ts'], ['Bash', 'pnpm test'], ['Read', 'README.md'], ['Edit', 'estimate.test.ts']]
  let beat = 0
  const heart = calm ? null : setInterval(() => {
    beat++
    for (const [key, s] of sessions) {
      if (s.state?.state !== 'working' || timers.get(key)?.length) continue
      const [tool, target] = BUSY[beat % BUSY.length]
      s.subagents.main = { tool: { name: tool, target } }
      s.subagents.agents.filter(a => a.state === 'working').forEach((a, i) => {
        const [name, t] = BUSY[(beat + i * 2 + 1) % BUSY.length]
        a.tool = { name, target: t }
        a.toolUses++
      })
      s.metrics.tokens += 340
      redraw(key)
    }
  }, 4000)
  heart?.unref()

  /* ── Git, as the console and the shell read it ── */

  const gitStatus = (s, long) => {
    const changed = s.files.slice(0, s.review?.uncommitted ?? 0)
    if (!long) return changed.map(([path, , gone]) => `${gone ? ' M' : '??'} ${path}\n`).join('')
    return `On branch ${s.review?.branch ?? 'main'}\n${changed.length ? `Changes not staged for commit:\n${changed.map(f => `\x1b[31m        modified:   ${f[0]}\x1b[0m`).join('\n')}` : 'nothing to commit, working tree clean'}`
  }
  const COMMITS = ['Add the tests', 'Read it from one place', 'Handle the empty case', 'First version', 'Move the types', 'Name things better', 'Remove what we do not use', 'Start on it', 'Set up the folder']
  const gitLog = s => COMMITS.slice(0, s.review?.commits ?? 3).map((m, i) => `${nextOid(i + (s.files[0]?.[1] ?? 5)).slice(0, 7)} ${m}`).join('\n')
  const gitDiff = (s) => {
    if (!s.files.length) return ''
    const wide = Math.max(...s.files.map(f => f[0].length)), most = Math.max(...s.files.map(f => f[1] + f[2]))
    const bar = n => Math.ceil((n / most) * 40)
    const sum = i => s.files.reduce((n, f) => n + f[i], 0)
    return `${s.files.map(([path, plus, minus]) => ` ${path.padEnd(wide)} | ${String(plus + minus).padStart(4)} ${'+'.repeat(bar(plus))}${'-'.repeat(minus ? bar(minus) : 0)}`).join('\n')}\n ${s.files.length} files changed, ${sum(1)} insertions(+), ${sum(2)} deletions(-)\n`
  }

  /* ── Starting ── */

  function start(b) {
    const now = new Date().toISOString()
    const account = b.account || 'personal'
    const cw = {
      project: b.project ?? '__general', type: b.type === 'dev' ? 'task' : b.type, account, harness: b.harness || 'claude', ...(b.model ? { model: b.model } : {}),
      workflow: b.workflow ?? '', worktree: world.projects[b.project]?.path ?? b.directory ?? '', notes: '', status: 'active', created: now, last_opened: now, opens: 0, skipPermissions: b.skipPermissions ?? false,
      ...(b.disabledMcps?.length ? { disabledMcps: b.disabledMcps } : {}),
    }
    let first = b.description
    if (cw.type === 'login') Object.assign(cw, { project: '__accounts', sessionDir: `login-${account}-${cw.harness}` })
    else if (cw.type === 'create') {
      if (!b.project?.trim()) return refuse(400, 'Project name is required')
      Object.assign(cw, { project: '__creating', task: b.project, sessionDir: `create-${b.project}-${Date.now()}`, notes: b.description ?? b.project })
    } else if (cw.type === 'general') {
      if (!world.projects[cw.project]) cw.project = '__general'
      Object.assign(cw, { task: b.task?.trim() || undefined, sessionDir: `general-${account}-${Date.now()}` })
    } else if (cw.type === 'loop') {
      if (!b.loopPrompt?.trim()) return refuse(400, 'Loop prompt is required')
      if (b.loopInterval && !/^\d+[smh]$/.test(b.loopInterval)) return refuse(400, 'Interval must be like 30s, 5m, 2h')
      const slug = b.name?.trim() || names(b.loopPrompt).slice(0, 30)
      first = `/loop ${b.loopInterval ? `${b.loopInterval} ` : ''}${b.loopPrompt}`
      Object.assign(cw, { task: slug, sessionDir: `loop-${slug}`, loop_prompt: b.loopPrompt, loop_interval: b.loopInterval ?? '' })
    } else {
      if (!world.projects[b.project] || !b.task?.trim()) return refuse(400, 'Project and task are required')
      let task = b.task.trim()
      if (/^https?:/.test(task)) {
        const source = /github\.com/.test(task) ? 'github' : /linear\.app/.test(task) ? 'linear' : /notion\./.test(task) ? 'notion' : 'url'
        Object.assign(cw, { source, source_url: task })
        task = source === 'github' ? /(\d+)\s*$/.exec(task)?.[1] ?? task : source === 'linear' ? /[A-Z]+-\d+/.exec(task)?.[0] ?? task : task.split('/').pop().replace(/-[a-f0-9]+$/, '').slice(0, 30)
      }
      task = task.replace(/^#/, '')
      const isReview = cw.type === 'review'
      Object.assign(cw, isReview ? { pr: task } : { task }, { sessionDir: `${isReview ? 'review-pr-' : 'task-'}${task}` })
      cw.worktree = `${world.projects[b.project].path}/.tasks/${task}`
      if (b.base && !world.branches[b.project]?.some(x => x.name === b.base.replace(/^origin\//, ''))) return refuse(400, `origin/${b.base} does not exist. Fetch the branches or check the name.`)
      first ??= isReview ? `Review pull request ${task}.` : `Work on ${task}.`
    }
    const key = keyOf(cw.project, cw.sessionDir)
    if (sessions.get(key)?.cw.status === 'active' && cw.type !== 'login') return refuse(409, `Session "${cw.task ?? cw.pr}" already exists for ${cw.project}. Pick a different name or open the existing task.`)
    const env = cw.project === 'acorn' && (cw.type === 'task' || cw.type === 'review') ? { db: `acorn_${(cw.task ?? cw.pr).toLowerCase().replace(/[^a-z0-9]+/g, '_')}`, redisIndex: 3, vars: ['DATABASE_URL', 'REDIS_URL'] } : null
    const branch = cw.type === 'review' ? `pull/${cw.pr}` : `task/${cw.task}`
    sessions.set(key, {
      cw, state: null, items: [], ask: [], files: [], notes: '', fresh: true, disabledMcps: b.disabledMcps ?? [], metrics: { context: 4, tokens: 8200, cost: 0.03 },
      updates: { sources: [], items: [] }, subagents: { main: null, agents: [] },
      review: cw.type === 'task' || cw.type === 'review' ? { workspace: 'ready', branch, base: `origin/${b.base ?? world.baseBranches[b.project] ?? 'main'}`, uncommitted: 0, commits: 0, upstream: null, unpushed: null, diff: { files: 0, insertions: 0, deletions: 0 }, pr: { status: 'none' }, prs: [], github: null, closeWarnings: [] } : null,
    })
    if (first) say(sessions.get(key), 'user', first)
    return { ok: true, session: cw, command: `cw ${cw.type}`, ...(env ? { env } : {}) }
  }

  /* ── Routes ── */

  const missing = () => refuse(404, 'Session not found')
  const withSession = run => (c) => { const s = find(c.params); return s ? run(c, s, keyOf(c.params.project, c.params.dir)) : missing() }
  const counts = () => Object.fromEntries([...sessions].map(([key, s]) => [key, s.updates.items.filter(i => i.state === 'new').length]).filter(([, n]) => n))
  const reviewOf = s => s.review ?? { workspace: s.cw.type === 'loop' ? 'ready' : 'none', branch: null, base: null, uncommitted: 0, commits: null, upstream: null, unpushed: null, diff: null, pr: { status: 'none' }, prs: [], github: null, closeWarnings: [] }

  function routes(r) {
    r.get('/api/cw/spaces', ({ query }) => [...sessions.values()].map(s => s.cw)
      .filter(cw => cw.type !== 'login' && (!query.get('project') || cw.project === query.get('project'))).sort((a, b) => Date.parse(b.last_opened) - Date.parse(a.last_opened)))
    r.get('/api/cw/session/:project/:dir', withSession((_, s) => s.cw))
    r.get('/api/cw/notes/:project/:dir', withSession((_, s) => ({ content: s.notes || `# ${s.cw.task ?? s.cw.pr ?? s.cw.sessionDir}\n\n## Status\n- [ ] In progress\n` })))
    r.get('/api/cw/session-states', () => ({ classifier: 'local', shadow: false, states: Object.fromEntries([...sessions].filter(([, s]) => s.state).map(([key, s]) => [key, s.state])) }))

    r.get('/api/cw/session/:project/:dir/mcps', withSession((_, s) => ({ disabledMcps: s.disabledMcps, launched: live(s) ? s.launched ?? [] : null })))
    r.put('/api/cw/session/:project/:dir/mcps', withSession(({ body }, s) => {
      if (!Array.isArray(body.disabledMcps)) return refuse(400, 'disabledMcps takes up to 64 MCP tool prefixes like mcp__linear')
      if (!isClaude(s)) return refuse(400, 'Only Claude Code sessions can turn MCPs on and off')
      s.disabledMcps = body.disabledMcps
      return { disabledMcps: s.disabledMcps, launched: live(s) ? s.launched ?? [] : null }
    }))

    r.get('/api/cw/conversation/:project/:dir', withSession(({ query }, s) => {
      if (!isClaude(s)) return refuse(400, 'The conversation is shown for Claude Code sessions')
      if (!s.items.length) return refuse(404, 'No conversation known for this session yet')
      const from = s.items.findIndex(i => i.id === query.get('after'))
      return { items: s.items.slice(from + 1).slice(-(Number(query.get('limit')) || 200)), cursor: s.items.at(-1).id }
    }))
    r.get('/api/cw/permission/:project/:dir', ({ params }) => {
      const s = find(params)
      const ask = s?.state?.state === 'permission' ? s.ask[0] : null
      if (!ask) return { prompt: null, answers: [] }
      if (ask.kind === 'permission') return { prompt: { question: ask.question, options: ask.options.map((label, i) => ({ key: String(i + 1), label })) }, answers: [...ANSWERS] }
      return { prompt: null, answers: [], menu: { question: ask.question, options: ask.options.map((o, index) => ({ index, ...o })), selected: ask.selected ?? 0, multi: false } }
    })
    const asking = (s, kind) => s.state?.state === 'permission' && s.ask[0]?.kind === kind
    r.post('/api/cw/permission/:project/:dir', withSession(({ body }, s, key) => {
      if (!ANSWERS.includes(body.answer)) return refuse(400, 'answer must be allow, deny or allow-session')
      if (!live(s)) return refuse(409, 'The session has no live terminal')
      if (!asking(s, 'permission')) return refuse(409, 'The prompt is gone')
      const at = ANSWERS.indexOf(body.answer), option = { key: String(at + 1), label: s.ask[0].options[at] }
      permit(key, body.answer)
      return { ok: true, option }
    }))
    r.post('/api/cw/choice/:project/:dir', withSession(({ body }, s, key) => {
      if (!asking(s, 'menu')) return refuse(409, 'The session is not asking anything')
      const option = s.ask[0].options[body.index]
      if (option?.label !== body.label) return refuse(409, 'The menu changed; read it again')
      if (option.typed) return refuse(409, 'Answer this one on the Mac')
      pick(key, body.index)
      return { ok: true, option: { index: body.index, ...option } }
    }))
    r.post('/api/cw/reply/:project/:dir', withSession(({ body }, s, key) => {
      const text = String(body.text ?? '').trim()
      if (!text || text.length > 20_000) return refuse(400, 'A reply of 1 to 20000 characters is required')
      if (!isClaude(s)) return refuse(400, 'Replies go to Claude Code sessions only')
      if (s.state?.state === 'permission') return refuse(409, 'The session is asking for a permission')
      if (!live(s)) return refuse(409, 'The session has no live terminal')
      reply(key, text)
      return { ok: true }
    }))
    r.post('/api/cw/interrupt/:project/:dir', withSession((_, s, key) => {
      if (s.state?.state !== 'working') return refuse(409, 'The session is not working')
      type(key, '\x1b')
      return { ok: true, restored: null }
    }))
    r.get('/api/cw/screen/:project/:dir', ({ params }) => {
      const s = find(params)
      return live(s) ? { screen: plain(draw(s, 110)).split('\n').slice(-120).join('\n') } : refuse(404, 'The session has no live terminal')
    })
    r.post('/api/cw/remote-control/:project/:dir', withSession((_, s) => (live(s) ? { url: 'https://claude.ai/code/session_demo', account: s.cw.account } : refuse(409, 'The session has no live terminal'))))
    r.post('/api/cw/launch/:project/:dir', withSession((_, s, key) => ({ ok: true, live: launch(key) })))
    r.post('/api/cw/terminal/kill', ({ body }) => { kill(keyOf(body.project, body.sessionDir)); return { ok: true } })
    r.post('/api/cw/terminal/command', ({ body }) => {
      const key = keyOf(body.project, body.sessionDir), s = sessions.get(key)
      if (!s || !/^\/\S/.test(body.line ?? '')) return refuse(400, 'project, sessionDir and a slash command on one line are required')
      if (!isClaude(s)) return refuse(400, 'only Claude Code sessions run plugin commands')
      if (!live(s)) return refuse(409, 'the session has no live terminal')
      reply(key, body.line)
      return { ok: true }
    })

    r.get('/api/cw/subagents/:project/:dir', ({ params }) => find(params)?.subagents ?? { main: null, agents: [] })
    r.get('/api/cw/subagents/:project/:dir/:agent', ({ params }) => find(params)?.transcripts?.[params.agent] ?? refuse(404, 'Unknown subagent'))

    r.get('/api/cw/updates', () => ({
      counts: counts(),
      statuses: Object.fromEntries([...sessions].flatMap(([key, s]) => { const status = s.updates.sources.find(x => x.snapshot?.status)?.snapshot.status; return status ? [[key, status]] : [] })),
    }))
    r.get('/api/cw/updates/:project/:dir', withSession(({ query }, s) => {
      if (query.get('fresh') === '1') for (const source of s.updates.sources) source.checkedAt = new Date().toISOString()
      return { sources: s.updates.sources, items: [...s.updates.items].sort((a, b) => b.at.localeCompare(a.at)) }
    }))
    r.post('/api/cw/updates/:project/:dir/seen', withSession(({ body }, s) => {
      if (body.all !== true && !Array.isArray(body.ids)) return refuse(400, 'Send ids or all: true')
      const found = s.updates.items.filter(i => i.state === 'new' && (body.all || body.ids.includes(i.id)))
      for (const item of found) item.state = 'seen'
      return { seen: found.length }
    }))
    r.post('/api/cw/updates/:project/:dir/send', withSession(({ body }, s, key) => {
      const item = s.updates.items.find(i => i.id === body.id)
      if (!item) return refuse(404, 'No such update')
      if (!live(s)) return refuse(409, 'the session has no live terminal')
      item.state = 'seen'
      s.typed = `${item.author} on ${item.where}: ${item.body}`.replace(/\n/g, ' ')
      redraw(key)
      return { ok: true }
    }))

    r.get('/api/cw/review-state/:project/:dir', withSession((_, s) => reviewOf(s)))
    const withPr = run => withSession((c, s) => { const pr = s.review?.prs.find(p => String(p.number) === c.params.number); return pr ? run(c, pr, s) : refuse(404, 'Pull request not found in this session') })
    r.get('/api/cw/pull-requests/:project/:dir/:number/merge', withPr(() => ({ methods: ['squash', 'merge', 'rebase'] })))
    r.post('/api/cw/pull-requests/:project/:dir/:number/merge', withPr(({ body }, pr, s) => {
      if (!body.method || !body.head) return refuse(400, 'method and head are required')
      if (pr.merge !== 'ready' || body.head !== pr.headRefOid) return refuse(409, 'It is not ready to merge any more')
      Object.assign(pr, { state: 'MERGED', merge: null })
      s.review.closeWarnings = s.review.closeWarnings.filter(w => w !== 'pr-open')
      return { merged: true }
    }))
    r.post('/api/cw/pull-requests/:project/:dir/:number/approve', withPr(({ body }, pr) => {
      if (body.head !== pr.headRefOid) return refuse(409, 'It has new commits')
      Object.assign(pr, { review: 'APPROVED', viewer: { author: false, approval: 'latest' }, merge: pr.checks === 'passing' ? 'ready' : pr.merge })
      return { approved: true }
    }))
    r.get('/api/cw/auto-approve', () => ({ reviews: Object.fromEntries([...sessions].filter(([, s]) => s.auto).map(([key, s]) => [key, s.auto])) }))
    r.put('/api/cw/auto-approve/:project/:dir', withSession(({ body }, s) => {
      if (typeof body.on !== 'boolean') return refuse(400, 'on must be true or false')
      if (s.cw.type !== 'review') return refuse(400, 'Only a pull request review can be approved')
      return (s.auto = { on: body.on, state: body.on ? 'waiting' : 'off', detail: body.on ? 'Looking at the pull request' : '', at: new Date().toISOString(), head: null, verdicts: [] })
    }))

    r.get('/api/cw/git/status/:project/:dir', withSession((_, s) => ({ output: gitStatus(s) })))
    r.get('/api/cw/git/log/:project/:dir', withSession((_, s) => ({ output: s.review ? `${gitLog(s)}\n` : '' })))
    r.get('/api/cw/git/branch/:project/:dir', withSession((_, s) => ({ branch: s.review?.branch ?? '' })))
    r.get('/api/cw/git/diff/:project/:dir', withSession((_, s) => ({ output: gitDiff(s) })))

    r.post('/api/cw/start', ({ body }) => start(body))
    r.post('/api/cw/done', ({ body }) => {
      const dir = body.sessionDir ?? `${body.type === 'review' ? 'review-pr-' : body.type === 'loop' ? 'loop-' : 'task-'}${body.task}`
      const key = keyOf(body.project, dir), s = sessions.get(key)
      if (!s) return missing()
      kill(key)
      if (s.cw.type === 'general') sessions.delete(key)
      else Object.assign(s.cw, { status: 'done', closed: new Date().toISOString() })
      return { ok: true }
    })

    /* projects and accounts */
    r.get('/api/cw/projects', () => world.projects)
    r.get('/api/cw/accounts', () => world.accounts)
    r.get('/api/cw/repositories', () => ({ repositories: world.repositories }))
    r.get('/api/cw/harnesses', () => ({ available: true, doctor: world.doctor, capabilities: world.capabilities, contextTokens: world.contextTokens }))
    r.get('/api/cw/usage', () => ({ available: true, usage: world.usage }))
    r.get('/api/cw/models', ({ query }) => {
      const harness = query.get('harness') ?? ''
      return world.models[harness] ? { harness, source: 'live', models: world.models[harness], detail: null } : refuse(404, 'Unknown account or harness')
    })
    r.get('/api/cw/agents', () => world.agents)
    r.put('/api/cw/agents', ({ body }) => {
      if (!Array.isArray(body.profiles)) return refuse(400, 'Up to 32 profiles with a unique id, a name, a harness and an optional model; and defaults that name a profile')
      return (world.agents = { profiles: body.profiles, defaults: Object.fromEntries(Object.entries(body.defaults ?? {}).filter(([, id]) => body.profiles.some(p => p.id === id))) })
    })
    const toolsOf = (query) => {
      const account = query.get('account') || world.projects[query.get('project')]?.account || null
      return { account, ...(world.tools[account] ?? { mcps: [], plugins: [], claudeAi: { state: 'not_connected', detail: null, connectors: [] } }) }
    }
    r.get('/api/cw/tools', ({ query }) => toolsOf(query))
    r.get('/api/cw/mcps', ({ query }) => {
      const { account, mcps, plugins } = toolsOf(query)
      return { account, global: Object.fromEntries(mcps.filter(m => m.source === 'account').map(m => [m.name, {}])), project: mcps.filter(m => m.source === 'project').map(m => m.name), cw: [], plugins: plugins.map(p => p.name) }
    })
    r.get('/api/cw/mcp-defaults', () => ({ names: world.mcpDefaults }))
    r.put('/api/cw/mcp-defaults', ({ body }) => ({ names: (world.mcpDefaults = body.names ?? null) }))
    r.get('/api/cw/editors', () => ({ enabled: true, editors: world.editors }))
    r.post('/api/cw/open-in-editor', () => ({ ok: true }))
    r.get('/api/cw/detect/:project', ({ params }) => ({
      hasPackageJson: true, hasTests: true, hasTailwind: params.project === 'lighthouse', hasShadcn: false, hasTokens: params.project !== 'mapmaker', hasFigmaConfig: params.project === 'acorn', hasPlaywright: params.project !== 'mapmaker', hasDockerfile: params.project === 'acorn' || params.project === 'lighthouse',
      framework: { acorn: 'next', lighthouse: 'vite', tidepool: 'expo' }[params.project] ?? null, testRunner: 'vitest',
    }))

    const known = run => c => (world.projects[c.params.project] ? run(c) : refuse(404, 'Unknown project'))
    r.get('/api/cw/branches/:project', known(({ params, query }) => {
      const words = (query.get('q') ?? '').toLowerCase().split(/\s+/).filter(Boolean)
      const all = world.branches[params.project] ?? []
      return { repoDefault: 'main', branches: words.length ? all.filter(b => words.every(w => b.name.toLowerCase().includes(w))).sort((a, b) => b.at - a.at).slice(0, 20) : [] }
    }))
    const settings = project => ({ baseBranch: world.baseBranches[project] ?? null, repoDefault: 'main' })
    r.get('/api/cw/project-settings/:project', known(({ params }) => settings(params.project)))
    r.put('/api/cw/project-settings/:project', known(({ params, body }) => {
      const name = body.baseBranch?.trim().replace(/^origin\//, '')
      if (name && !world.branches[params.project]?.some(b => b.name === name)) return refuse(400, `origin/${name} does not exist. Fetch the branches or check the name.`)
      if (name) world.baseBranches[params.project] = name
      else delete world.baseBranches[params.project]
      return settings(params.project)
    }))

    const page = project => world.pages[project] ?? { rev: 0, goal: '', brief: '', decisions: [], material: [] }
    r.get('/api/cw/project-pages/:project', known(({ params }) => page(params.project)))
    r.put('/api/cw/project-pages/:project', known(({ params, body }) => {
      const current = page(params.project)
      if (body.rev !== current.rev) return refuse(409, 'This page was changed somewhere else', { page: current })
      return (world.pages[params.project] = { ...body, rev: current.rev + 1 })
    }))
    r.post('/api/cw/project-pages/:project/images', known(({ raw }) => {
      const head = raw.subarray(0, 12).toString('latin1')
      const kind = head.startsWith('\x89PNG') ? 'png' : head.startsWith('\xff\xd8\xff') ? 'jpg' : head.startsWith('GIF8') ? 'gif' : head.startsWith('RIFF') && head.slice(8) === 'WEBP' ? 'webp' : null
      if (!kind) return refuse(400, 'Only PNG, JPEG, WebP and GIF images')
      const id = `${randomBytes(16).toString('hex')}.${kind}`
      world.images.set(id, raw)
      return { id }
    }))
    r.get('/api/cw/project-pages/:project/images/:id', known(({ params }) => {
      const bytes = world.images.get(params.id)
      const type = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' }[params.id.split('.')[1]]
      return bytes ? new Answer(200, bytes, type) : refuse(404, 'Unknown image')
    }))
    r.delete('/api/cw/project-pages/:project/images/:id', known(({ params }) => (world.images.delete(params.id) ? { ok: true } : refuse(404, 'Unknown image'))))

    /* start instructions */
    const compose = config => (config ? [config.text.trim(), ...config.links.filter(l => l.snapshot).map(l => `## ${l.title ?? 'Notion page'}\n(${l.url}, read ${l.readAt.slice(0, 10)})\n\n${l.snapshot}`)].filter(Boolean).join('\n\n') : '')
    const instructionsOf = ({ kind, name }) => {
      const config = world.instructions[`${kind}:${name}`] ?? null
      const account = kind === 'project' && !config ? world.projects[name]?.account : null
      const inherits = account ? { account, config: world.instructions[`account:${account}`] ?? null } : null
      return {
        scope: { kind, name }, config, inherits, legacy: [], composed: compose(config ?? inherits?.config ?? null),
        file: kind === 'account' ? `${HOME}/.cw/accounts/${name}/templates/start.md` : `${HOME}/.cw/sessions/${name}/START.md`,
      }
    }
    const read = new Map()
    r.get('/api/cw/start-instructions/:kind/:name', ({ params }) => instructionsOf(params))
    r.put('/api/cw/start-instructions/:kind/:name', ({ params, body }) => {
      const key = `${params.kind}:${params.name}`, before = world.instructions[key]
      if (!Array.isArray(body.links)) return refuse(400, 'Text up to 64 KB and up to 16 distinct Notion page links')
      const links = body.links.map(l => ({ ...before?.links.find(b => b.url === l.url), ...l }))
      if (body.text?.trim() || links.length) world.instructions[key] = { text: body.text ?? '', links }
      else delete world.instructions[key]
      return instructionsOf(params)
    })
    r.post('/api/cw/start-instructions/:kind/:name/refresh', ({ params, body }) => {
      const link = world.instructions[`${params.kind}:${params.name}`]?.links.find(l => l.url === body.url)
      if (!link) return refuse(404, 'that link is not in these instructions')
      const page = { url: link.url, title: link.title ?? 'Notion page', previous: link.snapshot ?? null, readAt: new Date().toISOString(), snapshot: `${link.snapshot ?? '- One page, one total'}\n- Large buttons, few words` }
      read.set(link.url, page)
      return page
    })
    r.post('/api/cw/start-instructions/:kind/:name/keep', ({ params, body }) => {
      const link = world.instructions[`${params.kind}:${params.name}`]?.links.find(l => l.url === body.url), page = read.get(body.url)
      if (!body.discard && (!page || !link)) return refuse(409, 'nothing read to keep; refresh first')
      if (!body.discard) Object.assign(link, { title: link.title ?? page.title, snapshot: page.snapshot, readAt: page.readAt })
      read.delete(body.url)
      return instructionsOf(params)
    })

    r.post('/api/cw/move-project', ({ body }) => {
      if (!world.projects[body.project]) return refuse(404, `Project "${body.project}" not found`)
      if (!world.accounts.includes(body.toAccount)) return refuse(404, `Account "${body.toAccount}" does not exist`)
      world.projects[body.project].account = body.toAccount
      return { ok: true }
    })
    r.post('/api/cw/delete-project', ({ body }) => {
      delete world.projects[body.project]
      delete world.pages[body.project]
      for (const [key, s] of [...sessions]) if (s.cw.project === body.project) { kill(key); sessions.delete(key) }
      return { ok: true, filesDeleted: Boolean(body.deleteFiles) }
    })
    r.post('/api/cw/register-project', ({ body }) => {
      if (!body.path || !body.account) return refuse(400, 'Path and account are required')
      const name = body.alias?.trim() || body.path.replace(/\/+$/, '').split('/').pop()
      if (world.projects[name]) return refuse(409, `Project "${name}" is already registered`)
      world.projects[name] = { path: body.path.replace(/^~/, HOME), account: body.account, type: body.type ?? 'web', registered: new Date().toISOString() }
      world.branches[name] = [{ name: 'main', at: Date.now() }]
      return { ok: true, project: name }
    })
    r.get('/api/cw/browse-dirs', ({ query }) => {
      const path = (query.get('path') || '~').replace(/^~/, HOME).replace(/(.)\/+$/, '$1')
      const code = `${HOME}/code`
      const inside = path === HOME ? ['code', 'Desktop', 'Documents', 'Downloads'] : path === code ? world.folders : world.folders.some(f => path === `${code}/${f}`) ? ['apps', 'docs', 'packages'] : null
      if (!inside) return refuse(404, `Path does not exist: ${path}`)
      return {
        ok: true, path, parent: path.slice(0, path.lastIndexOf('/')) || '/', home: HOME, isGitRepo: path.startsWith(`${code}/`),
        entries: inside.map(name => ({ name, path: `${path}/${name}`, isGitRepo: path === code })).sort((a, b) => a.name.localeCompare(b.name)),
      }
    })

    r.post('/api/cw/accounts', ({ body }) => {
      const name = body.name?.trim()
      if (!name) return refuse(400, 'Account name is required')
      if (world.accounts.includes(name)) return refuse(409, `Account "${name}" already exists`)
      world.accounts.push(name)
      const like = world.doctor.accounts[0]
      world.doctor.accounts.push({ ...like, name, root: `${HOME}/.cw/accounts/${name}`, default_harness: body.harness || 'claude', harnesses: like.harnesses.map(h => ({ ...h, status: h.harness === 'pi' ? 'not_installed' : 'not_logged_in', detail: null, config_dir: `${HOME}/.cw/accounts/${name}/${h.harness}` })) })
      return { ok: true, name }
    })
    r.delete('/api/cw/accounts/:name', ({ params }) => {
      if (!world.accounts.includes(params.name)) return refuse(404, `Account "${params.name}" not found`)
      world.accounts.splice(world.accounts.indexOf(params.name), 1)
      world.doctor.accounts = world.doctor.accounts.filter(a => a.name !== params.name)
      return { ok: true }
    })
  }

  /* ── Sockets ── */

  function openTerminal(project, dir, send, close) {
    const key = keyOf(project, dir), s = sessions.get(key)
    if (!s) { send({ type: 'error', message: `Session not found: ${project}/${dir}` }); close(4404); return null }
    launch(key)
    const view = { send, close, cols: 110 }
    terminals.set(key, new Set([...(terminals.get(key) ?? []), view]))
    show(s, view)
    return {
      message(m) {
        if (m.type === 'input' && typeof m.data === 'string') type(key, m.data)
        if (m.type === 'resize' && m.cols > 1) { view.cols = Math.max(24, Math.floor(m.cols)); show(s, view) }
      },
      closed() { terminals.get(key)?.delete(view) },
    }
  }

  function openShell(project, dir, send, close) {
    const key = keyOf(project, dir), s = sessions.get(key)
    if (!s || s.cw.status === 'done') { send({ type: 'error', message: s ? 'This session is done' : 'Orky does not know this session' }); close(4404); return null }
    if (!shells.has(key)) shells.set(key, new DemoShell(s, { home: HOME, gitStatus, gitLog, gitDiff }))
    const shell = shells.get(key)
    send({ type: 'scrollback', data: shell.past })
    shell.views.add(send)
    return { message: m => { if (m.type === 'input' && typeof m.data === 'string') shell.input(m.data) }, closed: () => shell.views.delete(send) }
  }

  return { routes, openTerminal, openShell, sessions, connect, reply, live, isClaude }
}
