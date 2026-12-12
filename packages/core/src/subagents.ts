import { readFile, stat } from 'node:fs/promises'
import { basename } from 'node:path'
import type { HookEvent } from './session-state.js'

// What a Claude Code session's subagents are doing, read from the hooks Forge gives the sessions it launches:
// the main agent's Agent call carries the task, SubagentStart the id, each PreToolUse inside a subagent its
// agent_id, and SubagentStop the end and the transcript. Never tool output or messages; of a tool's input only
// a short target (a file name, a search pattern, a command's first words).

export type SubagentState = 'working' | 'permission' | 'done'

export interface SubagentTool {
  name: string
  target?: string
}

export interface SubagentEntry {
  id: string
  type: string
  description: string | null
  state: SubagentState
  tool: SubagentTool | null
  toolUses: number
  startedAt: number
  endedAt: number | null
}

export interface SubagentsView {
  // the main agent's latest tool, null between turns
  main: { tool: SubagentTool } | null
  agents: SubagentEntry[]
}

export interface SubagentStep {
  tool: string
  target?: string
  at: number | null
}

export interface SubagentTranscript {
  prompt: string | null
  steps: SubagentStep[]
  answer: string | null
}

const TARGET_MAX = 60
const KEEP = 20
const PENDING_MAX = 20
const AGENT_ID = /^[A-Za-z0-9_-]{1,64}$/
const AGENT_TOOLS = new Set(['Agent', 'Task'])
// Claude Code's own plumbing: a subagent hands its answer back through this tool
const HIDDEN_TOOLS = new Set(['SubagentHandback'])

const clip = (s: string, max = TARGET_MAX) => (s.length > max ? `${s.slice(0, max - 1)}…` : s)
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined)

// leading VAR=value assignments are dropped, so a key set on the command line never shows
function commandHead(command: string): string | undefined {
  // `cd somewhere && pnpm test` reads as pnpm test
  const segments = command.split(/&&|\|\||;/).map(x => x.trim()).filter(Boolean)
  const segment = segments.find(x => !/^cd(\s|$)/.test(x)) ?? segments[0] ?? ''
  const words = segment.split(/\s+/).filter(Boolean)
  while (words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[0])) words.shift()
  const head: string[] = []
  for (const w of words) {
    // a subcommand is a plain word; a URL, a path or an assignment can carry a secret
    if (head.length && !/^[A-Za-z0-9_.:@-]+$/.test(w)) break
    if (/^(&&|\|\||\||;|>|<|2>)/.test(w) || w.startsWith('-')) break
    head.push(w)
    if (head.length === 2) break
  }
  return head.length ? clip(head.join(' ')) : undefined
}

export function toolTarget(name: string, input: unknown): string | undefined {
  if (!input || typeof input !== 'object') return undefined
  const i = input as Record<string, unknown>
  if (AGENT_TOOLS.has(name)) return str(i.description) && clip(str(i.description)!)
  const file = str(i.file_path) ?? str(i.notebook_path)
  if (file) return clip(basename(file))
  const pattern = str(i.pattern)
  if (pattern) return `"${clip(pattern)}"`
  const command = str(i.command)
  if (command) return commandHead(command)
  const url = str(i.url)
  if (url) {
    try { return new URL(url).host } catch { return undefined }
  }
  const query = str(i.query)
  if (query && (name === 'WebSearch' || name === 'ToolSearch')) return `"${clip(query)}"`
  return undefined
}

interface Session {
  sessionId: string | null
  transcriptPath: string | null
  mainTool: SubagentTool | null
  pending: Array<{ description: string; subagentType: string | null }>
  agents: Map<string, SubagentEntry>
  paths: Map<string, string>
}

export class SubagentTracker {
  private sessions = new Map<string, Session>()

  // only events StateTracker accepted for the session it follows reach here
  event(key: string, e: HookEvent): void {
    let s = this.sessions.get(key)
    if (!s || (e.name === 'SessionStart' && e.sessionId && s.sessionId && e.sessionId !== s.sessionId)) {
      s = { sessionId: e.sessionId ?? null, transcriptPath: null, mainTool: null, pending: [], agents: new Map(), paths: new Map() }
      this.sessions.set(key, s)
    }
    s.sessionId ??= e.sessionId ?? null
    if (e.transcriptPath && !e.agentId) s.transcriptPath = e.transcriptPath

    if (!e.agentId) {
      if (e.name === 'PreToolUse' && e.toolName) {
        s.mainTool = { name: e.toolName, target: e.toolTarget ?? e.task?.description }
        if (AGENT_TOOLS.has(e.toolName) && e.task) {
          s.pending.push({ description: e.task.description, subagentType: e.task.subagentType ?? null })
          if (s.pending.length > PENDING_MAX) s.pending.shift()
        }
      // a subagent's answer reaches the main agent as a UserPromptSubmit mid-turn, so only the turn's end clears it
      } else if (e.name === 'Stop' || e.name === 'StopFailure' || e.name === 'SessionStart') {
        s.mainTool = null
      }
      return
    }
    if (!AGENT_ID.test(e.agentId)) return

    if (e.toolName && HIDDEN_TOOLS.has(e.toolName)) return
    let a = s.agents.get(e.agentId)
    // Claude Code's own helpers (prompt suggestions and the like) report only a stop; a real subagent starts or calls a tool first
    if (!a && e.name !== 'SubagentStart' && e.name !== 'PreToolUse' && e.name !== 'PermissionRequest') return
    if (!a) {
      const type = e.agentType ?? 'agent'
      const at = s.pending.findIndex(p => !e.agentType || p.subagentType === e.agentType)
      const description = at >= 0 ? s.pending.splice(at, 1)[0].description : null
      a = { id: e.agentId, type, description, state: 'working', tool: null, toolUses: 0, startedAt: Date.now(), endedAt: null }
      s.agents.set(e.agentId, a)
      this.prune(s)
    }
    if (e.agentType) a.type = e.agentType
    if (a.state === 'done' && e.name !== 'SubagentStop') return

    switch (e.name) {
      case 'PreToolUse':
        a.state = 'working'
        if (e.toolName) a.tool = { name: e.toolName, target: e.toolTarget }
        a.toolUses++
        break
      case 'PermissionRequest':
        a.state = 'permission'
        if (e.toolName) a.tool = { name: e.toolName, target: e.toolTarget }
        break
      case 'PostToolUse': case 'PostToolUseFailure': case 'PermissionDenied':
        a.state = 'working'
        break
      case 'SubagentStop':
        a.state = 'done'
        a.tool = null
        a.endedAt ??= Date.now()
        a.description ??= e.description ?? null
        if (e.agentTranscriptPath) s.paths.set(a.id, e.agentTranscriptPath)
        break
    }
  }

  view(key: string): SubagentsView {
    const s = this.sessions.get(key)
    if (!s) return { main: null, agents: [] }
    return {
      main: s.mainTool ? { tool: { ...s.mainTool } } : null,
      agents: [...s.agents.values()].sort((x, y) => x.startedAt - y.startedAt).map(a => ({ ...a, tool: a.tool && { ...a.tool } })),
    }
  }

  // the stop names the file; before it, Claude Code keeps it beside the session's own transcript
  transcriptPath(key: string, agentId: string): string | null {
    const s = this.sessions.get(key)
    if (!s || !AGENT_ID.test(agentId) || !s.agents.has(agentId)) return null
    const known = s.paths.get(agentId)
    if (known) return known
    if (!s.transcriptPath?.endsWith('.jsonl')) return null
    return `${s.transcriptPath.slice(0, -'.jsonl'.length)}/subagents/agent-${agentId}.jsonl`
  }

  // the main session's own transcript, as its hooks named it
  sessionTranscript(key: string): string | null {
    const path = this.sessions.get(key)?.transcriptPath
    return path?.endsWith('.jsonl') ? path : null
  }

  forget(key: string): void {
    this.sessions.delete(key)
  }

  private prune(s: Session): void {
    if (s.agents.size <= KEEP) return
    const done = [...s.agents.values()].filter(a => a.state === 'done').sort((x, y) => (x.endedAt ?? 0) - (y.endedAt ?? 0) || x.startedAt - y.startedAt)
    for (const a of done) {
      if (s.agents.size <= KEEP) break
      s.agents.delete(a.id)
      s.paths.delete(a.id)
    }
  }
}

const TRANSCRIPT_MAX = 32 * 1024 * 1024
const PROMPT_MAX = 4000
const ANSWER_MAX = 8000
const STEPS_MAX = 300

const textOf = (content: unknown): string | null => {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return null
  const parts = content.filter((b): b is { type: 'text'; text: string } => b?.type === 'text' && typeof b.text === 'string').map(b => b.text)
  return parts.length ? parts.join('\n') : null
}

// a subagent's own transcript: what it was asked, the tools it called, and its last words
export async function readSubagentTranscript(path: string): Promise<SubagentTranscript | null> {
  let raw: string
  try {
    if ((await stat(path)).size > TRANSCRIPT_MAX) return null
    raw = await readFile(path, 'utf8')
  } catch {
    return null
  }
  let prompt: string | null = null
  let answer: string | null = null
  const steps: SubagentStep[] = []
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue
    let entry: { type?: string; timestamp?: string; message?: { content?: unknown } }
    try { entry = JSON.parse(line) } catch { continue }
    const content = entry.message?.content
    if (entry.type === 'user' && prompt === null) {
      prompt = textOf(content)
    } else if (entry.type === 'assistant' && Array.isArray(content)) {
      const at = entry.timestamp ? Date.parse(entry.timestamp) : NaN
      for (const block of content) {
        if (block?.type !== 'tool_use' || typeof block.name !== 'string') continue
        // newer Claude Code hands the answer back through a tool rather than as the last text
        if (HIDDEN_TOOLS.has(block.name)) {
          const message = str(block.input?.message)
          if (message) answer = message
          continue
        }
        steps.push({ tool: block.name, target: toolTarget(block.name, block.input), at: Number.isFinite(at) ? at : null })
      }
      const text = textOf(content)
      if (text?.trim()) answer = text
    }
  }
  return {
    prompt: prompt && clip(prompt, PROMPT_MAX),
    steps: steps.slice(-STEPS_MAX),
    answer: answer && clip(answer, ANSWER_MAX),
  }
}
