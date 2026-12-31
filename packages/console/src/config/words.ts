import type { SubagentTool } from '@forge-dev/core'

export type ViewState = 'permission' | 'question' | 'error' | 'unread' | 'working' | 'idle' | 'done'
export const STATE_WORD: Record<ViewState, string> = {
  permission: 'Asks permission', question: 'Asks a question', error: 'Stopped on an error', unread: 'Ready for you', working: 'Working', idle: 'Quiet', done: 'Done',
}

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`

// "now", "12 min", "3 h", "yesterday", "5 d": how long ago, short enough for a row
export function ago(ms: number, now = Date.now()): string {
  const s = Math.max(0, (now - ms) / 1000)
  if (!Number.isFinite(s)) return ''
  if (s < 50) return 'now'
  const m = s / 60, h = m / 60, d = h / 24
  if (m < 60) return `${Math.max(1, Math.round(m))} min`
  if (h < 24) return `${Math.round(h)} h`
  if (d < 2) return 'yesterday'
  if (d < 21) return `${Math.round(d)} d`
  return d < 60 ? `${Math.round(d / 7)} wk` : `${Math.round(d / 30)} mo`
}

export const took = (ms: number): string =>
  ms < 6e4 ? `${Math.max(1, Math.round(ms / 1000))} s` : ms < 36e5 ? `${Math.round(ms / 6e4)} min` : `${Math.round(ms / 36e5)} h`

const plain = (t: string) => t
  .replace(/```[\s\S]*?```/g, ' ').replace(/`([^`]*)`/g, '$1').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/^\s*(#+|[-*]|\d+\.|>)\s+/gm, '').replace(/\*\*|__/g, '')

const sentences = (p: string) => p.split(/(?<=[.?!:])\s+(?=[A-ZÁÉÍÓÚÑ¿¡"0-9])/)
const clip = (s: string) => (s.length > 170 ? `${s.slice(0, 168).trimEnd()}…` : s)

// what a waiting session asks, or else the first thing its last message says
export function gist(text: string | undefined): { text: string; asks: boolean } {
  const paras = plain(text ?? '').split(/\n\s*\n/).map(p => p.replace(/\s+/g, ' ').trim()).filter(Boolean)
  if (!paras.length) return { text: '', asks: false }
  const question = sentences(paras[paras.length - 1]).reverse().find(x => x.endsWith('?'))
  if (question) return { text: clip(question), asks: true }
  // a bare "Yes." says nothing alone, so it takes the next sentence with it
  let first = ''
  for (const x of paras.flatMap(sentences)) {
    first = first ? `${first} ${x}` : x
    if (first.length >= 24) break
  }
  return { text: clip(first.replace(/[.:]$/, '')), asks: false }
}

const TICKET = /^[a-z][a-z0-9]*-\d+$/i
const LINEAR_ISSUE = /^https:\/\/linear\.app\/[^/]+\/issue\/([a-z][a-z0-9]*-\d+)/i
// a task's ticket id: its name, or the Linear issue it was started from
export const ticketIdOf = (name: string, url?: string | null): string =>
  (TICKET.test(name) ? name : LINEAR_ISSUE.exec(url ?? '')?.[1] ?? '').toUpperCase()

// the id to show before a title; none for a pull request, nor when the title already says it
export const idBefore = (s: { ticket: string; title: string }): string =>
  TICKET.test(s.ticket) && !new RegExp(`(^|[^a-z0-9])${s.ticket}(?![0-9])`, 'i').test(s.title) ? s.ticket : ''
export const fullTitle = (s: { ticket: string; title: string }): string => [idBefore(s), s.title].filter(Boolean).join(' ')

// a ticket keeps its id, any other name reads as words
export const taskTitle = (name: string): string => TICKET.test(name) ? name.toUpperCase() : nameWords(name)

// "fix/login-retries" as a title
export function nameWords(name: string | undefined): string {
  const x = (name ?? '').split('/').pop()!.replace(/[-_]+/g, ' ').trim()
  return x ? x[0].toUpperCase() + x.slice(1) : 'Session'
}

const DOING: Record<string, string> = {
  Bash: 'Running', Read: 'Reading', Edit: 'Editing', Write: 'Writing', Grep: 'Searching for', Glob: 'Looking for',
  WebFetch: 'Opening', WebSearch: 'Searching the web', Agent: 'Asking a helper:', Task: 'Asking a helper:',
}

export const toolWords = (t: SubagentTool | null | undefined): string => t
  ? `${DOING[t.name] ?? `Using ${t.name.replace(/^mcp__(claude_ai_)?/, '').replace(/_+/g, ' ')}`}${t.target ? ` ${t.target}` : ''}`.replace(/:$/, '')
  : ''

// what the terminal shows above "Do you want to…": the whole command or change, not just its first words
export function dialogOf(screen: string): string {
  const lines = screen.split('\n').map(x => x.trimEnd())
  let q = lines.length - 1
  while (q >= 0 && !/^\s*(Do you want to|Would you like to) .+\?\s*$/.test(lines[q])) q--
  if (q < 0) return ''
  let from = q - 1
  while (from >= 0 && q - from < 40 && !/^\s*[─━═╭]{12,}/.test(lines[from])) from--
  const body = lines.slice(from + 1, q)
  const pad = Math.min(...body.filter(x => x.trim()).map(x => x.search(/\S/)))
  return body.map(x => x.slice(Number.isFinite(pad) ? pad : 0)).join('\n').trim()
}

// a link as it is typed: with or without https
export const isUrl = (t: string): boolean => /^https?:\/\/\S+$/i.test(t.trim()) || /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(t.trim())

const TOOL_ASKS: Record<string, string> = {
  Bash: 'Run a command', Edit: 'Change a file', Write: 'Write a file', MultiEdit: 'Change a file', NotebookEdit: 'Change a notebook',
  Read: 'Read a file', WebFetch: 'Read a web page', WebSearch: 'Search the web', ExitPlanMode: 'Start on this plan',
}

// what a tool that waits for permission wants to do, as a question
export function toolAsk(tool: string): string {
  if (TOOL_ASKS[tool]) return `${TOOL_ASKS[tool]}?`
  if (!tool.startsWith('mcp__')) return `Use ${tool}?`
  const [, server, ...name] = tool.split('__')
  return `Use ${name.join(' ').replace(/[_-]/g, ' ')} from ${server.replace(/^claude_ai_/, '').replace(/_/g, ' ')}?`
}
