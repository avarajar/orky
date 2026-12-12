import { open } from 'node:fs/promises'
import { join } from 'node:path'
import { toolTarget } from './subagents.js'

// A Claude Code session's conversation, read from its transcript: what the user typed, what the agent
// said, and each tool call as a one-line pointer. Never tool output, thinking, or Claude Code's own
// reminders and notifications.

export interface ConversationItem {
  // the transcript entry's uuid and the block's index in it
  id: string
  role: 'user' | 'agent' | 'tool'
  text?: string
  tool?: string
  target?: string
  at: number | null
}

export interface Conversation {
  items: ConversationItem[]
  // the last item's id, to ask only for newer ones next time
  cursor: string
}

export const CONVERSATION_TAIL_BYTES = 4 * 1024 * 1024
const LIMIT = 200
const TEXT_MAX = 8000
// Claude Code's own plumbing, never shown as a step
const HIDDEN_TOOLS = new Set(['SubagentHandback'])
// a uuid-like id: Claude Code's session ids, never a path
const SESSION_ID = /^[A-Za-z0-9-]{1,64}$/

const clip = (s: string) => (s.length > TEXT_MAX ? `${s.slice(0, TEXT_MAX - 1)}…` : s)

// text Claude Code writes as the user but nobody typed: reminders, notifications, a slash command's output
const injected = (text: string) => /^\s*<[a-z][\w-]*>/.test(text) || /^\s*\[Request interrupted/.test(text)

interface Entry {
  type?: string
  uuid?: string
  timestamp?: string
  isMeta?: boolean
  isSidechain?: boolean
  isCompactSummary?: boolean
  origin?: { kind?: string }
  message?: { content?: unknown }
}

async function readTail(path: string): Promise<string | null> {
  let file
  try {
    file = await open(path, 'r')
  } catch {
    return null
  }
  try {
    const { size } = await file.stat()
    const start = Math.max(0, size - CONVERSATION_TAIL_BYTES)
    const buffer = Buffer.alloc(size - start)
    await file.read(buffer, 0, buffer.length, start)
    const text = buffer.toString('utf8')
    // a tail starts mid-line: drop that piece
    return start > 0 ? text.slice(text.indexOf('\n') + 1) : text
  } catch {
    return null
  } finally {
    await file.close()
  }
}

function itemsOf(entry: Entry): ConversationItem[] {
  if (!entry.uuid || entry.isMeta || entry.isSidechain || entry.isCompactSummary) return []
  const parsed = entry.timestamp ? Date.parse(entry.timestamp) : NaN
  const at = Number.isFinite(parsed) ? parsed : null
  const content = entry.message?.content
  if (entry.type === 'user') {
    if (entry.origin?.kind && entry.origin.kind !== 'human') return []
    let text: string | null = null
    if (typeof content === 'string') text = content
    else if (Array.isArray(content)) {
      // a tool result comes back as a user entry; only typed text counts
      const parts = content.filter((b): b is { type: 'text'; text: string } => b?.type === 'text' && typeof b.text === 'string').map(b => b.text)
      text = parts.length ? parts.join('\n') : null
    }
    if (!text?.trim() || injected(text)) return []
    return [{ id: `${entry.uuid}:0`, role: 'user', text: clip(text.trim()), at }]
  }
  if (entry.type !== 'assistant' || !Array.isArray(content)) return []
  const items: ConversationItem[] = []
  content.forEach((block: { type?: string; text?: unknown; name?: unknown; input?: unknown }, index) => {
    const id = `${entry.uuid}:${index}`
    if (block?.type === 'text' && typeof block.text === 'string' && block.text.trim()) {
      items.push({ id, role: 'agent', text: clip(block.text.trim()), at })
    } else if (block?.type === 'tool_use' && typeof block.name === 'string' && !HIDDEN_TOOLS.has(block.name)) {
      const target = toolTarget(block.name, block.input)
      items.push(target ? { id, role: 'tool', tool: block.name, target, at } : { id, role: 'tool', tool: block.name, at })
    }
  })
  return items
}

// the newest `limit` items (200 by default) of the transcript's last 4 MiB; with `after`, only the ones past it
export async function readConversation(path: string, opts: { after?: string; limit?: number } = {}): Promise<Conversation | null> {
  const raw = await readTail(path)
  if (raw === null) return null
  const all: ConversationItem[] = []
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue
    let entry: Entry
    try { entry = JSON.parse(line) } catch { continue }
    if (!entry || typeof entry !== 'object') continue
    all.push(...itemsOf(entry))
  }
  const cursor = all.length ? all[all.length - 1].id : (opts.after ?? '')
  let items = all
  if (opts.after) {
    const at = all.findIndex(i => i.id === opts.after)
    // a cursor that fell out of the tail gets everything there is
    if (at >= 0) items = all.slice(at + 1)
  }
  const limit = Math.max(1, Math.min(opts.limit ?? LIMIT, LIMIT))
  return { items: items.slice(-limit), cursor }
}

// what the agent last said, for a waiting session's card
export function lastAgentText(items: ConversationItem[]): string | null {
  for (let i = items.length - 1; i >= 0; i--) {
    if (items[i].role === 'agent' && items[i].text) return items[i].text!
  }
  return null
}

// where Claude Code keeps the transcript of a session it ran in `cwd` under `configDir`
export function claudeTranscriptPath(configDir: string, cwd: string, sessionId: string): string | null {
  if (!cwd || !SESSION_ID.test(sessionId)) return null
  return join(configDir, 'projects', cwd.replace(/[^A-Za-z0-9]/g, '-'), `${sessionId}.jsonl`)
}
