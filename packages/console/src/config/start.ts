import type { HarnessesResponse } from '../hooks/useHarnesses.js'
import { missingTicketToken, ticketSourceOf } from '../hooks/useHarnesses.js'
import { cleanBranch } from './branches.js'
import { inferTask } from './inference.js'
import { MAX_DISABLED } from './mcps.js'
import { harnessReady } from './models.js'
import { findCell, getHarnessStyle, type QuickType } from './types.js'

// What a composer holds, what it sends and what keeps it from starting.

export interface Draft {
  text: string
  // the project it starts in, or NO_PROJECT
  project?: string
  account?: string
  kind?: QuickType
  // a saved agent's id
  agent?: string
  harness?: string
  model?: string
  disabledMcps?: string[]
  every?: string
  base?: string
  workflow?: string
  // its own name, when the text is only the description
  name?: string
  // start even though the ticket cannot be read
  noTicket?: boolean
  // a module's start: nobody saw that it would run without asking
  asks?: boolean
}

// skips: it runs without asking for permission
export interface StartPlan { project: string; harness: string; model: string; skips: boolean }

const PR_LINK = /^https?:\/\/github\.com\/[^/\s]+\/[^/\s]+\/pull\/\d+/
const PR_NUMBER = /^#?(\d{1,6})$/

// what you pick wins; else a pull request link is a review and a ticket is dev
export function kindOf(d: Draft): QuickType {
  if (d.kind) return d.kind
  const text = d.text.trim()
  if (/\s/.test(text) || !(/^https?:/.test(text) || /^#\d+$/.test(text))) return 'general'
  const guess = inferTask(text)?.kind
  return guess === 'pr' ? 'review' : guess === 'linear' || guess === 'notion' ? 'dev' : 'general'
}

// a pull request as CW takes it: its number, or its link without what follows the number
export function pullRequestOf(text: string): string | null {
  const value = text.trim()
  return PR_LINK.exec(value)?.[0] ?? PR_NUMBER.exec(value)?.[1] ?? null
}

// the project a pasted pull request belongs to, by its repository's address
export function projectOfLink(text: string, repositories: Record<string, string>): string | null {
  const repo = PR_LINK.exec(text.trim())?.[0].split('/pull/')[0].toLowerCase()
  return repo ? Object.keys(repositories).find(id => repositories[id].toLowerCase() === repo) ?? null : null
}

const slug = (text: string): string => text.split(/\s+/).slice(0, 5).join('-').normalize('NFD').replace(/[^\w-]/g, '')
  .replace(/[-_]+/g, '-').replace(/^-|-$/g, '').toLowerCase()

const isTicket = (word: string): boolean => /^[A-Z][A-Z0-9]*-\d+$/.test(word) || (/^https?:/.test(word) && ticketSourceOf(word) !== null)

// the branch: a ticket, else the first words in plain letters; the rest is the description
export function taskFrom(text: string, name?: string): { task: string; description?: string } {
  const value = text.trim()
  if (name?.trim()) return { task: name.trim(), ...(value ? { description: value } : {}) }
  const [first, ...rest] = value.split(/\s+/)
  if (!rest.length && /^(https?:\S+|[\w./-]+)$/.test(first)) return { task: first }
  if (isTicket(first)) return { task: first, description: value.slice(first.length).trim() }
  return { task: slug(value) || 'task', description: value }
}

export const EVERY = /^\d+[smh]$/

export interface StartBody {
  type: QuickType | 'task' | 'create'
  account: string
  project?: string
  task?: string
  description?: string
  harness?: string
  model?: string
  skipPermissions?: boolean
  disabledMcps?: string[]
  base?: string
  workflow?: string
  loopPrompt?: string
  loopInterval?: string
  directory?: string
}

export function startBody(d: Draft, kind: QuickType, account: string, plan: StartPlan, disabledMcps: string[]): StartBody {
  const text = d.text.trim()
  const body: StartBody = { type: kind, account, harness: plan.harness }
  if (plan.project) body.project = plan.project
  if (plan.model) body.model = plan.model
  if (plan.skips) body.skipPermissions = true
  if (disabledMcps.length) body.disabledMcps = disabledMcps.slice(0, MAX_DISABLED)
  if (kind === 'general' && text) body.description = text
  if (kind === 'review') body.task = pullRequestOf(text) ?? text
  if (kind === 'dev') {
    Object.assign(body, taskFrom(text, d.name))
    const base = cleanBranch(d.base ?? '')
    if (base) body.base = base
    if (d.workflow) body.workflow = d.workflow
  }
  if (kind === 'loop') {
    body.loopPrompt = text
    if (d.every?.trim()) body.loopInterval = d.every.trim()
  }
  return body
}

/* ── What stops a start, and the way out of it ── */

// claude: switch to Claude Code; anyway: start without the ticket
export type StartFix = 'connect' | 'accounts' | 'claude' | 'anyway'
export interface StartCheck { id: 'account' | 'loop' | 'missing' | 'signin' | 'ticket' | 'review' | 'every'; text: string; fixes: StartFix[] }

export interface StartContext { kind: QuickType; account: string; harness: string; response: HarnessesResponse | null }

export function startChecks(d: Draft, { kind, account, harness, response }: StartContext): StartCheck[] {
  const checks: StartCheck[] = []
  const doctor = response?.available ? response.doctor : null
  const name = getHarnessStyle(harness).label
  const claude: StartFix[] = harness !== 'claude' && doctor && harnessReady(doctor, account, 'claude') ? ['claude'] : []
  if (!account) checks.push({ id: 'account', text: 'There is no account to run it on yet.', fixes: ['accounts'] })
  if (kind === 'loop' && harness !== 'claude') {
    checks.push({ id: 'loop', text: `Loops run on Claude Code, not on ${name}.`, fixes: ['claude'] })
  } else if (doctor && account) {
    const cell = findCell(doctor, account, harness)
    if (cell?.status === 'not_installed') {
      const detail = typeof cell.detail === 'string' && cell.detail ? ` ${cell.detail}` : ''
      checks.push({ id: 'missing', text: `${name} is not installed.${detail}`, fixes: [...claude, 'accounts'] })
    } else if (cell?.status === 'not_logged_in') {
      checks.push({ id: 'signin', text: `${account} is not signed in to ${name}.`, fixes: ['connect', ...claude] })
    }
  }
  const ticket = kind === 'dev' ? taskFrom(d.text, d.name).task : ''
  if (ticket && !d.noTicket && missingTicketToken(response, harness, ticket)) {
    const [service, token] = ticketSourceOf(ticket) === 'linear' ? ['Linear', 'LINEAR_API_KEY'] : ['Notion', 'NOTION_TOKEN']
    checks.push({ id: 'ticket', text: `${name} cannot open ${service} here and CW has no ${token}, so it would start without the ticket.`, fixes: [...claude, 'anyway'] })
  }
  if (kind === 'review' && d.text.trim() && !pullRequestOf(d.text)) {
    checks.push({ id: 'review', text: 'A review needs the pull request link or its number.', fixes: [] })
  }
  if (kind === 'loop' && d.every?.trim() && !EVERY.test(d.every.trim())) {
    checks.push({ id: 'every', text: 'Write how often as 30s, 5m or 2h.', fixes: [] })
  }
  return checks
}

// what Start does with this text, for the line beside the kinds
export function startHint(d: Draft, kind: QuickType, inProject: boolean): string {
  if (!inProject) return 'Pick a project for the other kinds'
  if (kind === 'general') return 'A conversation, no branch'
  if (kind === 'review') return pullRequestOf(d.text) ? 'Opens it in its own folder' : 'Paste the pull request link or its number'
  if (kind === 'loop') return 'It repeats what you write'
  if (!d.text.trim() && !d.name?.trim()) return 'Its own branch, up to a pull request'
  const { task } = taskFrom(d.text, d.name)
  return ticketSourceOf(task) ? 'The ticket goes into its notes first' : `On branch task/${task}`
}

// the session a refused start already has, from the server's own words
export function takenDir(error: string, kind: QuickType): string | null {
  const name = /"([^"]+)" already exists/.exec(error)?.[1]
  return name ? `${kind === 'review' ? 'review-pr-' : kind === 'loop' ? 'loop-' : 'task-'}${name}` : null
}
