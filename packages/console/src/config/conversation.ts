// What the server reads of a session: its conversation and its open prompt, for the console and the phone.

// one line of a session's Claude Code conversation; a tool call is a pointer, never its output
export interface ConversationItem { id: string; role: 'user' | 'agent' | 'tool'; text?: string; tool?: string; target?: string; at: number | null }

// polling with ?after= hands back what came since; anything seen twice is kept once, in order
export function mergeConversation(prev: ConversationItem[], next: ConversationItem[]): ConversationItem[] {
  if (!next.length) return prev
  const seen = new Set(prev.map(i => i.id))
  const added = next.filter(i => !seen.has(i.id))
  return added.length ? [...prev, ...added] : prev
}

// steps in a row read as one line, so what was said stays in view
export type Turn = { kind: 'said'; id: string; item: ConversationItem } | { kind: 'steps'; id: string; items: ConversationItem[] }

export function turnsOf(items: ConversationItem[]): Turn[] {
  const turns: Turn[] = []
  for (const item of items) {
    const last = turns[turns.length - 1]
    if (item.role !== 'tool') turns.push({ kind: 'said', id: item.id, item })
    else if (last?.kind === 'steps') last.items.push(item)
    else turns.push({ kind: 'steps', id: item.id, items: [item] })
  }
  return turns
}

const ASK_MAX = 200

export const lastAgentText = (items: ConversationItem[]): string => [...items].reverse().find(i => i.role === 'agent' && i.text)?.text ?? ''

// what a waiting session last said, short enough for its card
export function lastAgentLine(items: ConversationItem[]): string | null {
  for (let i = items.length - 1; i >= 0; i--) {
    const text = items[i]!.role === 'agent' ? items[i]!.text?.replace(/\s+/g, ' ').trim() : ''
    if (text) return text.length > ASK_MAX ? `${text.slice(0, ASK_MAX - 1)}…` : text
  }
  return null
}

export type PromptAnswer = 'allow' | 'allow-session' | 'deny'
export const ANSWER_LABEL: Record<PromptAnswer, string> = { allow: 'Allow', 'allow-session': 'Allow for this session', deny: 'Deny' }
export interface MenuOption { index: number; label: string; detail?: string; typed?: boolean }
// any other Claude Code menu on screen (folder trust, a question Claude asks), from choice-menu.ts on the Mac
export interface PromptMenu { question: string; options: MenuOption[]; selected: number; multi: boolean }
export interface PromptInfo { prompt: { question: string; options: Array<{ key: string; label: string }> } | null; answers: PromptAnswer[]; menu?: PromptMenu }
