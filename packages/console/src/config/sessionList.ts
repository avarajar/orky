import { fullTitle } from './words.js'
import type { AutoApproveView, StoredUpdate, UpdatesView } from '@forge-dev/core'
import type { Group, SessionView } from '../state/live.js'
import type { SessionFilters, SessionSort } from '../state/filters.js'
import { reviewNote } from './review.js'
import { updateTitle } from './updates.js'

// What Home and All sessions pick out of the sessions.

export type ListState = SessionFilters['state']
export type Facet = 'project' | 'account' | 'kind' | 'harness'
export const FACETS: Facet[] = ['project', 'account', 'kind', 'harness']

// groupOf is passed in, so this stays free of the live stores
type GroupOf = (s: SessionView) => Group

const inState = (s: SessionView, state: ListState, groupOf: GroupOf): boolean =>
  state === 'done' ? s.archived : !s.archived && (state === 'all' || groupOf(s) === state)

const wordsOf = (query: string): string[] => query.toLowerCase().split(/\s+/).filter(Boolean)

// every filter but the state, and but one of them for its own counts
function matches(s: SessionView, f: SessionFilters, words: string[], skip?: Facet): boolean {
  const text = `${s.title} ${s.project} ${s.says} ${s.harnessName} ${s.ticket} ${s.account} ${s.branch ?? ''} ${s.dir}`.toLowerCase()
  return words.every(w => text.includes(w)) && FACETS.every(k => k === skip || !f[k] || s[k] === f[k])
}

export interface SessionList {
  list: SessionView[]
  // how many each state would show
  states: Record<ListState, number>
  // the values each filter can take with the others as they are
  facets: Record<Facet, Map<string, number>>
}

const STATES: ListState[] = ['all', 'need', 'ready', 'work', 'quiet', 'done']

export function filterSessions(all: SessionView[], f: SessionFilters, sort: SessionSort, groupOf: GroupOf): SessionList {
  const words = wordsOf(f.query)
  const pool = all.filter(s => matches(s, f, words))
  const states = Object.fromEntries(STATES.map(k => [k, pool.filter(s => inState(s, k, groupOf)).length])) as Record<ListState, number>
  const facets = Object.fromEntries(FACETS.map((k) => {
    const counts = new Map<string, number>()
    for (const s of all) if (inState(s, f.state, groupOf) && matches(s, f, words, k)) counts.set(s[k], (counts.get(s[k]) ?? 0) + 1)
    if (f[k] && !counts.has(f[k])) counts.set(f[k], 0)
    return [k, counts]
  })) as Record<Facet, Map<string, number>>
  const quiet = (s: SessionView) => Number(groupOf(s) === 'quiet')
  const list = pool.filter(s => inState(s, f.state, groupOf)).sort((a, b) => (sort === 'project' ? quiet(a) - quiet(b) : 0) || b.at - a.at)
  return { list, states, facets }
}

export const isNarrowed = (f: SessionFilters): boolean => Boolean(f.query.trim()) || FACETS.some(k => f[k])

// a row's second line: the approval or the loop's pace first, then what it does
export function rowSays(s: SessionView, auto: AutoApproveView | undefined): { tag: { label: string; token: string } | null; says: string } {
  const tag = s.kind === 'review' && s.pr ? reviewNote(s.pr, auto) : null
  const every = s.kind === 'loop' && s.cw.loop_interval ? `Every ${s.cw.loop_interval}. ` : ''
  return { tag, says: `${every}${s.says}` }
}

export const doneToday = (all: SessionView[], now = new Date()): number => {
  const midnight = new Date(now).setHours(0, 0, 0, 0)
  return all.filter(s => s.archived && s.at >= midnight).length
}

export interface News { s: SessionView; update: StoredUpdate | null }

// what is new on the tickets and pull requests, latest first; one not read yet counts as a line of its own
export function newsOf(sessions: SessionView[], views: Record<string, UpdatesView>): News[] {
  const time = (n: News) => (n.update ? Date.parse(n.update.at) || 0 : 0)
  return sessions.filter(s => !s.archived && s.fresh > 0).flatMap((s): News[] => {
    const items = (views[s.id]?.items ?? []).filter(i => i.state === 'new')
    return items.length ? items.map(update => ({ s, update })) : [{ s, update: null }]
  }).sort((a, b) => time(b) - time(a))
}

export function newsWords({ s, update }: News): string {
  if (!update) return `${s.fresh === 1 ? '1 new update' : `${s.fresh} new updates`} on ${fullTitle(s)}`
  // a change is told by what changed, a comment by who wrote it
  if (update.kind && update.kind !== 'comment') return `${updateTitle(update)} in ${update.where}`
  return `${update.author} ${update.edited ? 'changed a comment' : update.excerpt ? 'commented on the code' : 'commented'} in ${update.where}`
}
