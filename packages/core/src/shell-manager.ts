import * as pty from 'node-pty'
import type { IPty } from 'node-pty'
import { mkdirSync, statSync } from 'node:fs'
import { userInfo } from 'node:os'
import type { CWSession } from './cw-types.js'
import { envForAgent } from './cw-doctor.js'
import { IDLE_TIMEOUT_MS } from './pty-manager.js'

// A plain login shell in a session's folder, apart from PTYManager so it never counts as an agent's terminal

export type ShellClientMessage =
  | { type: 'input'; data: string }
  | { type: 'resize'; cols: number; rows: number }

export type ShellServerMessage =
  | { type: 'scrollback'; data: string }
  | { type: 'output'; data: string }
  | { type: 'exit'; code: number }
  | { type: 'error'; message: string }

export interface ShellView {
  send: (message: ShellServerMessage) => void
  // refused: the view must not reconnect on its own
  close: (reason: 'refused' | 'restart') => void
}

export interface ShellDeps {
  session: (project: string, sessionDir: string) => CWSession | null
  projectPath: (project: string) => string | null
  generalDir: string
  baseEnv?: () => Record<string, string> | null
  sessionEnv?: (project: string, sessionDir: string) => Record<string, string> | null
  // replaced in tests
  spawn?: (shell: string, options: { cwd: string; env: Record<string, string> }) => IPty
  now?: () => number
}

interface Shell {
  pty: IPty
  project: string
  sessionDir: string
  cwd: string
  past: string[]
  pastLength: number
  views: Set<ShellView>
  // when the last view left; a shell opens with one
  idleSince: number | null
  subscriptions: pty.IDisposable[]
}

export const SHELL_SCROLLBACK_CHARS = 200_000
const CHECK_INTERVAL_MS = 30_000
const MAX_COLS = 500
const MAX_ROWS = 300

// Orky's own settings, CW's and each harness's; CW_HOME only says where CW lives
const PRIVATE_ENV = /^(FORGE_|CW_(?!HOME$)|CLAUDE_|CODEX_|OPENCODE_|PI_CODING_)/

export function shellEnv(env: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const out = envForAgent(env)
  for (const name of Object.keys(out)) if (PRIVATE_ENV.test(name)) delete out[name]
  // an app opened from Finder has no locale, and the shell would garble accents
  if (!out.LANG && !out.LC_ALL && !out.LC_CTYPE) out.LANG = 'en_US.UTF-8'
  out.COLORTERM = 'truecolor'
  return out
}

function loginShell(): string {
  if (process.env.SHELL) return process.env.SHELL
  try {
    return userInfo().shell || '/bin/zsh'
  } catch {
    return '/bin/zsh'
  }
}

const spawnLogin: NonNullable<ShellDeps['spawn']> = (shell, { cwd, env }) =>
  pty.spawn(shell, ['-l'], { name: 'xterm-256color', cols: 100, rows: 30, cwd, env })

const isFolder = (path: string) => {
  try { return statSync(path).isDirectory() } catch { return false }
}

const size = (value: unknown, max: number): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 2 ? Math.min(Math.floor(value), max) : null

export class ShellManager {
  private readonly shells = new Map<string, Shell>()
  private readonly timer: ReturnType<typeof setInterval>

  constructor(private readonly deps: ShellDeps) {
    this.timer = setInterval(() => this.check(), CHECK_INTERVAL_MS)
    this.timer.unref()
  }

  private now(): number {
    return (this.deps.now ?? Date.now)()
  }

  private folder(project: string, sessionDir: string): { cwd: string } | { error: string } {
    const session = this.deps.session(project, sessionDir)
    if (!session) return { error: 'Orky does not know this session' }
    if (session.status === 'done') return { error: 'This session is done' }
    let cwd = session.worktree
    if (!cwd && session.type === 'general') {
      cwd = this.deps.generalDir
      try { mkdirSync(cwd, { recursive: true }) } catch { /* reported as missing below */ }
    }
    // CW keeps no worktree for a loop, which runs in the project's own folder
    if (!cwd && session.type === 'loop') cwd = this.deps.projectPath(project) ?? ''
    if (!cwd) return { error: 'This session has no folder yet' }
    return isFolder(cwd) ? { cwd } : { error: 'The folder of this session is not there any more' }
  }

  // joins the session's shell, opening it first when there is none
  attach(project: string, sessionDir: string, view: ShellView): { ok: true } | { ok: false; error: string } {
    const key = `${project}::${sessionDir}`
    const place = this.folder(project, sessionDir)
    if ('error' in place) return { ok: false, error: place.error }
    let shell = this.shells.get(key)
    if (!shell) {
      try {
        shell = this.open(key, project, sessionDir, place.cwd)
      } catch (err) {
        console.error(`[shell] could not start for ${key}: ${(err as Error).message}`)
        return { ok: false, error: 'The shell could not start' }
      }
    }
    if (shell.past.length > 0) view.send({ type: 'scrollback', data: shell.past.join('') })
    shell.views.add(view)
    shell.idleSince = null
    return { ok: true }
  }

  private open(key: string, project: string, sessionDir: string, cwd: string): Shell {
    const env = { ...shellEnv(), ...this.deps.baseEnv?.(), ...this.deps.sessionEnv?.(project, sessionDir) }
    const proc = (this.deps.spawn ?? spawnLogin)(loginShell(), { cwd, env })
    const shell: Shell = { pty: proc, project, sessionDir, cwd, past: [], pastLength: 0, views: new Set(), idleSince: this.now(), subscriptions: [] }
    shell.subscriptions.push(
      proc.onData((data) => {
        this.keep(shell, data)
        for (const view of shell.views) view.send({ type: 'output', data })
      }),
      proc.onExit(({ exitCode }) => {
        this.drop(key, shell)
        for (const view of shell.views) {
          view.send({ type: 'exit', code: exitCode })
          view.close('refused')
        }
      }),
    )
    this.shells.set(key, shell)
    return shell
  }

  private keep(shell: Shell, data: string): void {
    const chunk = data.slice(-SHELL_SCROLLBACK_CHARS)
    shell.past.push(chunk)
    shell.pastLength += chunk.length
    let extra = 0
    while (shell.pastLength > SHELL_SCROLLBACK_CHARS) shell.pastLength -= shell.past[extra++].length
    if (extra > 0) shell.past.splice(0, extra)
  }

  detach(project: string, sessionDir: string, view: ShellView): void {
    const shell = this.shells.get(`${project}::${sessionDir}`)
    if (shell?.views.delete(view) && shell.views.size === 0) shell.idleSince = this.now()
  }

  // what a view sent, unchecked; anything that is not a known message is ignored
  receive(project: string, sessionDir: string, view: ShellView, raw: string): void {
    const shell = this.shells.get(`${project}::${sessionDir}`)
    if (!shell?.views.has(view)) return
    try {
      const message = JSON.parse(raw) as { type?: unknown; data?: unknown; cols?: unknown; rows?: unknown } | null
      if (message?.type === 'input' && typeof message.data === 'string') shell.pty.write(message.data)
      if (message?.type === 'resize') {
        const cols = size(message.cols, MAX_COLS)
        const rows = size(message.rows, MAX_ROWS)
        if (cols && rows) shell.pty.resize(cols, rows)
      }
    } catch { /* not JSON, or the shell is just ending */ }
  }

  private drop(key: string, shell: Shell): void {
    for (const subscription of shell.subscriptions) subscription.dispose()
    if (this.shells.get(key) === shell) this.shells.delete(key)
  }

  // a reason is shown to its views, which then stay closed; without one they may reconnect
  kill(key: string, reason?: string): void {
    const shell = this.shells.get(key)
    if (!shell) return
    this.drop(key, shell)
    try { shell.pty.kill() } catch { /* already gone */ }
    for (const view of shell.views) {
      if (reason) view.send({ type: 'error', message: reason })
      view.close(reason ? 'refused' : 'restart')
    }
  }

  killProject(project: string): void {
    for (const [key, shell] of this.shells) if (shell.project === project) this.kill(key, 'This project was removed')
  }

  has(key: string): boolean {
    return this.shells.has(key)
  }

  // ends shells nobody looks at, and those whose folder or session ended outside Orky
  check(): void {
    for (const [key, shell] of this.shells) {
      if (!isFolder(shell.cwd)) this.kill(key, 'The folder of this session is not there any more')
      else if (this.deps.session(shell.project, shell.sessionDir)?.status === 'done') this.kill(key, 'This session is done')
      else if (shell.idleSince !== null && this.now() - shell.idleSince > IDLE_TIMEOUT_MS) this.kill(key)
    }
  }

  dispose(): void {
    clearInterval(this.timer)
    for (const key of this.shells.keys()) this.kill(key)
  }
}
