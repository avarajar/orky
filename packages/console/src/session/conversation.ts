import { plural } from '../config/words.js'
import { turnsOf, type ConversationItem, type Turn } from '../config/conversation.js'

export type Row = Turn | { kind: 'mark'; id: string; text: string }

const PAUSE_MS = 60 * 60_000
const dayOf = (ms: number) => new Date(ms).setHours(0, 0, 0, 0)

// "Today, 14:05", "Yesterday, 09:10", "12 Dec, 14:05"
export function markText(at: number, now: number): string {
  const time = new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  const days = Math.round((dayOf(now) - dayOf(at)) / 86_400_000)
  const d = new Date(at)
  const year = d.getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric'
  const day = days === 0 ? 'Today' : days === 1 ? 'Yesterday' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year })
  return `${day}, ${time}`
}

// what was said, steps folded, with a mark where a day starts or after an hour of silence
export function rowsOf(items: ConversationItem[], now: number): Row[] {
  const rows: Row[] = []
  let last: number | null = null
  for (const turn of turnsOf(items)) {
    const list = turn.kind === 'said' ? [turn.item] : turn.items
    const at = list.find(i => i.at)?.at ?? null
    if (at !== null && (last === null || dayOf(at) !== dayOf(last) || at - last > PAUSE_MS)) rows.push({ kind: 'mark', id: `mark ${turn.id}`, text: markText(at, now) })
    last = [...list].reverse().find(i => i.at)?.at ?? last
    rows.push(turn)
  }
  return rows
}

const DID: Record<string, string> = {
  Bash: 'Ran', Read: 'Read', Edit: 'Edited', MultiEdit: 'Edited', Write: 'Wrote', Grep: 'Searched', Glob: 'Looked for', WebFetch: 'Opened',
  WebSearch: 'Searched the web', Agent: 'Asked a helper', Task: 'Asked a helper', Skill: 'Used', ToolSearch: 'Loaded tools',
}

export function stepText(tool: string | undefined, target?: string): string {
  const name = tool ?? 'Tool'
  const did = DID[name] ?? name.replace(/^mcp__(claude_ai_)?/, '').replace(/__/g, ', ').replace(/_/g, ' ')
  return target ? `${did} ${target}` : did
}

export function stepsLine(items: ConversationItem[], live: boolean): string {
  const last = items[items.length - 1]
  const text = stepText(last.tool, last.target)
  if (items.length === 1) return text
  return live ? `${text}, step ${items.length}` : `${plural(items.length, 'step')}, last: ${text}`
}

// Claude Code compacts at about this much context
export const COMPACTS_AT = 80
export function contextNote(context: number | null): string | null {
  if (context === null || context < COMPACTS_AT - 10) return null
  return context >= COMPACTS_AT
    ? `Context is ${Math.round(context)}% full. It compacts soon and may forget older details.`
    : `Context is ${Math.round(context)}% full. It compacts at ${COMPACTS_AT}%.`
}

export interface Command { name: string; about: string }

// what a reply that starts with a slash could mean, names that start with it first
export function matchCommands(text: string, commands: Command[], max = 6): Command[] {
  const typed = /^\/(\S*)$/.exec(text)?.[1].toLowerCase()
  if (typed === undefined) return []
  const seen = new Set<string>()
  const rank = (c: Command) => (c.name.slice(1).toLowerCase().startsWith(typed) ? 0 : 1)
  return commands
    .filter((c) => {
      if (seen.has(c.name) || !c.name.toLowerCase().includes(typed)) return false
      seen.add(c.name)
      return true
    })
    .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
    .slice(0, max)
}
