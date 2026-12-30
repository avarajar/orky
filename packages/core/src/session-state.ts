import { classifyLocal } from './state-classifier-local.js'
import { createJevClassifier } from './state-classifier-jev.js'
import { terminalText, type Classification, type SessionState, type StateClassifier } from './state-classifier.js'
import { TerminalScreen } from './terminal-screen.js'

// Holds the state of every live terminal. It sees each output chunk but only classifies once the
// output settles, so a remote classifier is asked at most once per pause, never per chunk.

export interface SessionStateEntry {
  state: SessionState
  confidence: number
  since: number
  source: string
  exitCode?: number
  // while a Claude Code permission prompt is open: the tool and a short pointer to what it acts on
  permission?: { tool: string; target?: string }
}

export interface StateTrackerOptions {
  remote?: StateClassifier | null
  // quiet time before the screen is read
  settleMs?: number
  // continuous output this long means working, whatever was on screen before
  burstMs?: number
  // local answers at or above this are not sent to the remote classifier
  localTrust?: number
  // remote answers below this are ignored
  remoteMin?: number
  // ask the remote classifier about every new screen, errors included, and never apply its answer
  shadow?: boolean
  keepExitedMs?: number
  onError?: (err: Error) => void
  // every remote call, for comparing the remote classifier with the local rules
  onRemote?: (call: RemoteCall) => void
  // a session's state or the moment it entered it changed (keep-awake and push follow this)
  onChange?: (key: string, entry: SessionStateEntry, prev: SessionStateEntry | undefined) => void
}

export interface RemoteCall {
  at: number
  key: string
  harness: string
  // what the remote classifier was sent
  screen: string
  local: Classification
  remote: Classification | null
  error: string | null
  latencyMs: number
  outcome: 'applied' | 'low-confidence' | 'stale' | 'shadow' | 'failed'
}

const TAIL_CHARS = 32_000

// what Forge keeps of a Claude Code hook event; never tool output or messages, of a tool's input only a short
// target (`toolTarget` in subagents.ts) and an Agent call's description and type, of a prompt its first words
export interface HookEvent {
  name: string
  sessionId?: string
  // SessionStart: startup, resume, clear or compact
  source?: string
  notificationType?: string
  // set on events from inside a subagent, and on SubagentStart and SubagentStop
  agentId?: string
  agentType?: string
  toolName?: string
  toolTarget?: string
  // the main agent's Agent call: the task it hands to the subagent it is about to start
  task?: { description: string; subagentType?: string }
  // the session's own transcript, and a finished subagent's
  transcriptPath?: string
  agentTranscriptPath?: string
  // SubagentStop: the subagent's description as Claude Code lists its background tasks
  description?: string
  // UserPromptSubmit: the prompt's first words, on one line, to name a general session
  prompt?: string
}

// Subagent events and SessionEnd change no state; SessionEnd hands the session back to the screen
export function hookState(event: HookEvent): SessionState | null {
  switch (event.name) {
    case 'SessionStart': case 'Stop': return 'waiting'
    case 'UserPromptSubmit': case 'PreToolUse': case 'PostToolUse': case 'PostToolUseFailure': case 'PermissionDenied': case 'PreCompact': return 'working'
    case 'PermissionRequest': return 'permission'
    case 'StopFailure': return 'error'
    case 'Notification':
      // an MCP server asking the user something needs them as a permission does
      if (event.notificationType === 'permission_prompt' || event.notificationType === 'elicitation_dialog') return 'permission'
      if (event.notificationType === 'idle_prompt') return 'waiting'
      return null
    default: return null
  }
}

interface HookFollow {
  // the Claude session whose events count; agent teammates and older loop runs share the key
  sessionId: string | null
}

interface Tracked {
  key: string
  harness: string
  raw: string
  lastOutputAt: number
  burstStart: number | null
  version: number
  timer: ReturnType<typeof setTimeout> | null
  screen: TerminalScreen
  askedScreen: string | null
  entry: SessionStateEntry
  exitedAt: number | null
  // set while Claude Code hooks drive this session's state
  hook: HookFollow | null
}

export class StateTracker {
  private sessions = new Map<string, Tracked>()
  private readonly remote: StateClassifier | null
  private readonly settleMs: number
  private readonly burstMs: number
  private readonly localTrust: number
  private readonly remoteMin: number
  private readonly shadow: boolean
  private readonly keepExitedMs: number
  private readonly onError: (err: Error) => void
  private readonly onRemote: (call: RemoteCall) => void
  private readonly onChange: (key: string, entry: SessionStateEntry, prev: SessionStateEntry | undefined) => void

  constructor(options: StateTrackerOptions = {}) {
    this.remote = options.remote ?? null
    this.settleMs = options.settleMs ?? 1500
    this.burstMs = options.burstMs ?? 2000
    this.localTrust = options.localTrust ?? 0.9
    this.remoteMin = options.remoteMin ?? 0.6
    this.shadow = options.shadow ?? false
    this.keepExitedMs = options.keepExitedMs ?? 10 * 60 * 1000
    this.onError = options.onError ?? (() => {})
    this.onRemote = options.onRemote ?? (() => {})
    this.onChange = options.onChange ?? (() => {})
  }

  get remoteName(): string | null {
    return this.remote?.name ?? null
  }

  get isShadow(): boolean {
    return this.remote !== null && this.shadow
  }

  track(key: string, harness: string): void {
    const now = Date.now()
    this.forget(key)
    const tracked: Tracked = {
      key, harness, raw: '', lastOutputAt: now, burstStart: now, version: 0, timer: null, screen: new TerminalScreen(), askedScreen: null, exitedAt: null, hook: null,
      entry: { state: 'working', confidence: 0.6, since: now, source: 'local' },
    }
    this.sessions.set(key, tracked)
    this.schedule(key, tracked)
    try { this.onChange(key, { ...tracked.entry }, undefined) } catch { /* a listener never breaks tracking */ }
  }

  output(key: string, chunk: string): void {
    const tracked = this.sessions.get(key)
    if (!tracked || tracked.exitedAt !== null) return
    tracked.screen.write(chunk)
    // a terminal query such as a cursor position request can repeat every 200 ms while nothing is drawn
    if (!terminalText(chunk).trim()) return
    const now = Date.now()
    tracked.raw = (tracked.raw + chunk).slice(-TAIL_CHARS)
    tracked.lastOutputAt = now
    tracked.version++
    tracked.burstStart ??= now
    // with hooks, only a granted permission whose tool runs long has no event until it ends
    const burstMayApply = tracked.hook ? tracked.entry.state === 'permission' : tracked.entry.state !== 'working'
    if (now - tracked.burstStart >= this.burstMs && burstMayApply) {
      this.apply(tracked, { state: 'working', confidence: 0.95, source: 'local' })
    }
    this.schedule(key, tracked)
  }

  exit(key: string, exitCode: number): void {
    const tracked = this.sessions.get(key)
    if (!tracked) return
    if (tracked.timer) clearTimeout(tracked.timer)
    tracked.timer = null
    tracked.exitedAt = Date.now()
    tracked.version++
    this.apply(tracked, { state: 'exited', confidence: 1, source: 'local' })
    tracked.entry.exitCode = exitCode
  }

  // true when the event belongs to the session this key follows (not a teammate's, not an older run's)
  hookEvent(key: string, event: HookEvent): boolean {
    const tracked = this.sessions.get(key)
    if (!tracked || tracked.exitedAt !== null) return false
    const id = event.sessionId ?? null
    if (event.name === 'SessionStart') {
      // a teammate starts while the lead runs (source startup); /clear and /resume switch the lead's own session
      const switches = event.source === 'clear' || event.source === 'resume'
      if (tracked.hook?.sessionId && id !== tracked.hook.sessionId && !switches) return false
      tracked.hook = { sessionId: id }
    } else if (!tracked.hook) {
      if (event.name === 'SessionEnd') return false
      tracked.hook = { sessionId: id }
    } else if (tracked.hook.sessionId && id && id !== tracked.hook.sessionId) {
      return false
    } else if (!tracked.hook.sessionId) {
      tracked.hook.sessionId = id
    }
    if (event.name === 'SessionEnd') {
      tracked.hook = null
      return true
    }
    const state = hookState(event)
    if (!state) return true
    // a remote answer about an older screen must not land after this
    tracked.version++
    // output drawn before the event (the spinner before a permission dialog) is not a burst after it
    tracked.burstStart = null
    const permission = state === 'permission' && event.toolName ? { tool: event.toolName, target: event.toolTarget } : undefined
    this.apply(tracked, { state, confidence: 1, source: 'hook' }, permission)
    return true
  }

  // a turn stopped before it answered leaves no mark on the screen and fires no hook
  turnStopped(key: string): void {
    const tracked = this.sessions.get(key)
    if (!tracked || tracked.entry.state !== 'working') return
    tracked.version++
    this.apply(tracked, { state: 'waiting', confidence: 0.95, source: 'local' })
  }

  resize(key: string, cols: number, rows: number): void {
    this.sessions.get(key)?.screen.resize(cols, rows)
  }

  forget(key: string): void {
    const tracked = this.sessions.get(key)
    if (tracked?.timer) clearTimeout(tracked.timer)
    tracked?.screen.dispose()
    this.sessions.delete(key)
  }

  // what the terminal shows now, read through the emulator; null for a session that is not tracked
  readScreen(key: string): Promise<string | null> {
    const tracked = this.sessions.get(key)
    return tracked ? tracked.screen.read() : Promise.resolve(null)
  }

  keys(): string[] {
    return [...this.sessions.keys()]
  }

  get(key: string): SessionStateEntry | undefined {
    const tracked = this.sessions.get(key)
    return tracked ? { ...tracked.entry } : undefined
  }

  snapshot(): Record<string, SessionStateEntry> {
    const now = Date.now()
    const out: Record<string, SessionStateEntry> = {}
    for (const [key, tracked] of this.sessions) {
      if (tracked.exitedAt !== null && now - tracked.exitedAt > this.keepExitedMs) {
        this.sessions.delete(key)
        continue
      }
      out[key] = { ...tracked.entry }
    }
    return out
  }

  dispose(): void {
    for (const key of [...this.sessions.keys()]) this.forget(key)
  }

  private schedule(key: string, tracked: Tracked): void {
    if (tracked.timer) clearTimeout(tracked.timer)
    tracked.timer = setTimeout(() => this.settle(key, tracked), this.settleMs)
  }

  private apply(tracked: Tracked, c: Classification, permission?: SessionStateEntry['permission']): void {
    const prev = { ...tracked.entry }
    if (c.state !== tracked.entry.state) tracked.entry.since = Date.now()
    tracked.entry.state = c.state
    tracked.entry.confidence = c.confidence
    tracked.entry.source = c.source
    // a hook names the tool; a screen read of the same prompt keeps what the hook said
    if (c.state !== 'permission') delete tracked.entry.permission
    else if (permission) tracked.entry.permission = permission
    if (prev.state !== tracked.entry.state || prev.since !== tracked.entry.since) {
      try { this.onChange(tracked.key, { ...tracked.entry }, prev) } catch { /* a listener never breaks tracking */ }
    }
  }

  private settle(key: string, tracked: Tracked): void {
    tracked.timer = null
    tracked.burstStart = null
    if (this.sessions.get(key) !== tracked || tracked.exitedAt !== null) return
    // a timer can fire a millisecond before Date.now() says settleMs went by
    const quietMs = Math.max(Date.now() - tracked.lastOutputAt, this.settleMs)
    const input = { text: terminalText(tracked.raw), quietMs, harness: tracked.harness, exitCode: null }
    const local = classifyLocal(input)
    if (tracked.hook) {
      // exact error markers still count, and an interrupted turn or a permission refused with Esc fires no Stop
      const settledWaiting = (tracked.entry.state === 'working' || tracked.entry.state === 'permission')
        && local.state === 'waiting' && local.confidence >= this.localTrust
      if (local.state === 'error' || settledWaiting) this.apply(tracked, local)
      return
    }
    this.apply(tracked, local)
    if (!this.remote) return
    // error markers are exact API and limit messages, so a remote guess never overrules one
    if (!this.shadow && (local.confidence >= this.localTrust || local.state === 'error')) return
    const remote = this.remote
    const version = tracked.version
    void tracked.screen.read().then((screen) => {
      if (this.sessions.get(key) !== tracked || tracked.version !== version) return
      if (!screen.trim() || screen === tracked.askedScreen) return
      tracked.askedScreen = screen
      const startedAt = Date.now()
      const record = (answer: Classification | null, error: string | null, outcome: RemoteCall['outcome']) => this.onRemote({
        at: startedAt, key, harness: input.harness, screen, local, remote: answer, error, latencyMs: Date.now() - startedAt, outcome,
      })
      remote.classify({ ...input, screen }).then(
        (answer) => {
          if (this.shadow) return record(answer, null, 'shadow')
          if (this.sessions.get(key) !== tracked || tracked.version !== version) return record(answer, null, 'stale')
          if (answer.confidence < this.remoteMin) return record(answer, null, 'low-confidence')
          this.apply(tracked, answer)
          record(answer, null, 'applied')
        },
        (err: unknown) => {
          const error = err instanceof Error ? err : new Error(String(err))
          record(null, error.message, 'failed')
          this.onError(error)
        },
      )
    })
  }
}

// Sending terminal text to a remote service is opt-in: the classifier and the key must both be set
export function remoteClassifierFromEnv(env: NodeJS.ProcessEnv = process.env): { remote: StateClassifier | null; shadow: boolean; warning: string | null } {
  const shadow = env.FORGE_JEV_SHADOW === '1'
  if (env.FORGE_STATE_CLASSIFIER !== 'jev') return { remote: null, shadow: false, warning: null }
  if (!env.TYPESAFE_API_KEY) return { remote: null, shadow: false, warning: 'FORGE_STATE_CLASSIFIER=jev needs TYPESAFE_API_KEY; reading session states with local rules only' }
  return { remote: createJevClassifier({ apiKey: env.TYPESAFE_API_KEY, model: env.FORGE_JEV_MODEL || undefined }), shadow, warning: null }
}
