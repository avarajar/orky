// What each session's terminal shows, drawn from the same data as its conversation.

const paint = code => text => `\x1b[${code}m${text}\x1b[0m`
const bold = paint('1'), dim = paint('2'), blue = paint('38;5;111'), green = paint('38;5;114'), amber = paint('38;5;179'), red = paint('38;5;203'), grey = paint('38;5;245')
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]/g
export const plain = text => text.replace(ANSI, '')

const wrap = (line, width) => {
  if (line.length <= width) return [line]
  const pad = /^\s*/.exec(line)[0], out = []
  let row = pad
  for (const word of line.trim().split(' ')) {
    if (row.trim() && row.length + word.length + 1 > width) { out.push(row); row = pad }
    row += row.trim() ? ` ${word}` : word
  }
  return [...out, row]
}
const colour = line => line.replace(/\*\*(.+?)\*\*/g, (_, t) => bold(t)).replace(/`([^`]+)`/g, (_, t) => blue(t)).replace(/^#+ (.+)/, (_, t) => bold(t))
const block = (mark, text, width) => {
  let code = false
  return text.split('\n').flatMap((line) => {
    if (line.startsWith('```')) { code = !code; return [] }
    return code ? [green(line.slice(0, width - 2))] : wrap(line, width - 2).map(colour)
  }).map((line, i) => `${i ? ' ' : mark} ${line}`)
}
const k = n => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n))
const MODEL = { opus: 'Opus 5.6', sonnet: 'Sonnet 5.6', haiku: 'Haiku 5.5', fable: 'Fable 5.2' }
const MARK = { claude: '⏺', codex: '•', opencode: '┃' }

function dialog(ask, width) {
  const rows = [dim('─'.repeat(width))]
  if (ask.kind === 'permission') {
    rows.push(blue(` ${ask.title}`), '', ...ask.command.map(l => `   ${l}`), dim(`   ${ask.note}`), '', ` ${ask.question}`)
    ask.options.forEach((o, i) => rows.push(i === ask.selected ? blue(` ❯ ${i + 1}. ${o}`) : `   ${i + 1}. ${o}`))
    return [...rows, '', dim(' Esc to cancel · Tab to amend')]
  }
  rows.push(dim(`  ${ask.title}`), '', bold(`  ${ask.question}`))
  ask.options.forEach((o, i) => {
    rows.push(i === ask.selected ? blue(`  ❯ ${i + 1}. ${o.label}`) : `    ${i + 1}. ${o.label}`)
    if (o.detail) rows.push(...wrap(o.detail, width - 8).map(l => dim(`       ${l}`)))
  })
  return [...rows, '', dim('  ↑/↓ to navigate · enter to select · esc to cancel')]
}

const elapsed = (ms) => { const n = Math.max(1, Math.round(ms / 1000)); return n < 60 ? `${n}s` : `${Math.floor(n / 60)}m ${n % 60}s` }

export function drawScreen(session, { now = Date.now(), width = 110, limits = '' } = {}) {
  const { cw, items, state, ask, metrics, typed = '' } = session
  const harness = cw.harness ?? 'claude'
  const mark = MARK[harness] ?? '•', prompt = harness === 'codex' ? '›' : '❯'
  const rows = harness === 'claude'
    ? [`${amber('▐▛███▜▌')}  ${bold('Claude Code')} ${grey('v2.1.278')}`, `${amber('▝▜█████▛▘')} ${grey(`${MODEL[cw.model] ?? cw.model ?? 'Opus 5.6'} · ${cw.account}`)}`, `${amber('  ▘▘ ▝▝')}   ${grey(cw.worktree.replace(/^\/Users\/demo/, '~') || '~')}`, '']
    : [`${bold(harness === 'codex' ? '>_ OpenAI Codex' : 'opencode')} ${grey(cw.model ?? '')}`, grey(cw.worktree.replace(/^\/Users\/demo/, '~')), '']
  for (const item of items) {
    if (item.role === 'user') rows.push(...wrap(item.text, width - 2).map((l, i) => bold(`${i ? ' ' : prompt} ${l}`)), '')
    else if (item.role === 'agent') rows.push(...block(/^API Error/.test(item.text) ? red(mark) : mark, item.text, width), '')
    else {
      const name = item.tool.replace(/^mcp__(claude_ai_)?/, '').replace(/__/, ' · ')
      rows.push(`${green(mark)} ${bold(name)}${item.target ? grey(`(${item.target})`) : ''}`, '')
    }
  }
  if (state?.state === 'permission' && ask.length) return [...rows, ...dialog({ selected: 0, ...ask[0] }, width)].join('\n')
  if (state?.state === 'working') rows.push(`${amber(harness === 'claude' ? '✳ Working…' : '◦ Working')} ${grey(`(${elapsed(now - state.since)} · esc to interrupt)`)}`, '')
  rows.push(dim('─'.repeat(width)), `${prompt} ${typed}\x1b[7m \x1b[0m`, dim('─'.repeat(width)))
  if (harness === 'claude') {
    rows.push(`  ${blue(cw.project.startsWith('__') ? 'home' : cw.project)} │ ${MODEL[cw.model] ?? cw.model ?? 'Opus 5.6'} │ ctx:${Math.round(metrics.context)}% (${k(metrics.tokens)}/200k)${limits ? ` │ ${limits}` : ''} │ $${metrics.cost.toFixed(2)}`)
    rows.push(amber(cw.skipPermissions ? '  ⏵⏵ bypass permissions on' : '  ⏵⏵ accept edits on') + grey(' (shift+tab to cycle)'))
  } else rows.push(grey(`  ${cw.model ?? harness} · ${cw.worktree.replace(/^\/Users\/demo/, '~')}`))
  return rows.join('\n')
}

/* ── The shell beside an agent: a prompt that knows a few commands ── */

export class DemoShell {
  constructor(session, env) {
    this.session = session
    this.env = env
    this.views = new Set()
    this.line = ''
    this.history = []
    this.at = 0
    this.past = `${grey('Last login: today on ttys004')}\r\n${this.prompt()}`
  }

  prompt() {
    const { cw, review } = this.session
    const folder = (cw.worktree || `${this.env.home}/code/${cw.project}`).split('/').pop()
    return `${blue(folder)} ${review?.branch ? green(`(${review.branch})`) + ' ' : ''}$ `
  }

  out(data) {
    this.past = (this.past + data).slice(-200_000)
    for (const send of this.views) send({ type: 'output', data })
  }

  input(data) {
    if (data === '\x1b[A' || data === '\x1b[B') {
      this.at = Math.max(0, Math.min(this.history.length, this.at + (data === '\x1b[A' ? -1 : 1)))
      this.line = this.history[this.at] ?? ''
      this.out(`\r\x1b[K${this.prompt()}${this.line}`)
      return
    }
    if (data.startsWith('\x1b')) return
    for (const ch of data) {
      if (ch === '\r' || ch === '\n') {
        const line = this.line.trim()
        this.line = ''
        if (line) this.history.push(line)
        this.at = this.history.length
        this.out('\r\n')
        if (line === 'clear') this.clear()
        else if (line) this.out(`${this.run(line)}\n`.replace(/\n+$/, '\n').replace(/^\n$/, '').replace(/\r?\n/g, '\r\n'))
        this.out(this.prompt())
      } else if (ch === '\x7f') {
        if (this.line) { this.line = this.line.slice(0, -1); this.out('\b \b') }
      } else if (ch === '\x03') { this.line = ''; this.out(`^C\r\n${this.prompt()}`) }
      else if (ch === '\x0c') { this.clear(); this.out(this.prompt() + this.line) }
      else if (ch >= ' ') { this.line += ch; this.out(ch) }
    }
  }

  clear() { this.past = ''; this.out('\x1b[2J\x1b[H') }

  run(line) {
    const { cw, review, files } = this.session
    const [cmd, ...args] = line.split(/\s+/)
    const folder = cw.worktree || `${this.env.home}/code/${cw.project}`
    if (cmd === 'echo') return args.join(' ').replace(/^(["'])(.*)\1$/, '$2')
    if (cmd === 'pwd') return folder
    if (cmd === 'whoami') return 'demo'
    if (cmd === 'date') return new Date().toString()
    if (cmd === 'ls') return `${['apps', 'docs', 'packages', 'services'].map(blue).join('  ')}  README.md  package.json  pnpm-lock.yaml`
    if (cmd === 'cat' && args[0] === 'README.md') return `# ${cw.project}\n\nRun it with pnpm dev.`
    if (cmd === 'git' && args[0] === 'status') return this.env.gitStatus(this.session, true)
    if (cmd === 'git' && args[0] === 'log') return this.env.gitLog(this.session).split('\n').map(l => l.replace(/^\w+/, amber)).join('\n')
    if (cmd === 'git' && args[0] === 'diff') return this.env.gitDiff(this.session).replace(/\++/g, green).replace(/(?<=\s|m)-+$/gm, red)
    if (cmd === 'git' && args[0] === 'branch') return green(`* ${review?.branch ?? 'main'}`)
    if (/^(pnpm|npm)$/.test(cmd) && /test/.test(line)) {
      const tests = files.filter(f => /test/.test(f[0]))
      return `${tests.map(f => ` ${green('✓')} ${f[0]} ${grey(`(${Math.max(3, Math.round(f[1] / 9))} tests)`)}`).join('\n')}\n\n ${bold('Test Files')}  ${green(`${Math.max(1, tests.length) + 11} passed`)}\n ${bold('     Tests')}  ${green('87 passed')}\n ${bold('  Duration')}  2.41s`
    }
    if (cmd === 'help') return 'Try: ls, pwd, cat README.md, git status, git log, git diff, pnpm test, echo, clear'
    return `zsh: command not found: ${cmd}`
  }
}
