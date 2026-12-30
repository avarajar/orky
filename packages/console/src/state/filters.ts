import { signal } from '@preact/signals'
import type { Group } from './live.js'
import { go } from './nav.js'
import { kept } from './storage.js'

// what All sessions shows

export type SessionSort = 'project' | 'recent'
export interface SessionFilters {
  query: string
  // done lists the ones closed; all is every open one
  state: 'all' | 'done' | Group
  project: string
  account: string
  kind: string
  harness: string
}
export const NO_FILTERS: SessionFilters = { query: '', state: 'all', project: '', account: '', kind: '', harness: '' }
export const filters = signal<SessionFilters>(NO_FILTERS)
export const setFilter = (change: Partial<SessionFilters>): void => { filters.value = { ...filters.value, ...change } }

export const sort = signal<SessionSort>(kept.get('sort', 'project'))
export const setSort = (next: SessionSort): void => { sort.value = next; kept.set('sort', next) }

export function showSessionsOf(project: string): void {
  filters.value = { ...NO_FILTERS, project }
  go({ v: 'sessions' })
}
