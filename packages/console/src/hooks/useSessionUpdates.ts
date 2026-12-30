import { signal } from '@preact/signals'
import { readJson } from '../config/api.js'
import { risenCounts } from '../config/updates.js'

// unread updates per session key, shared by rows, lane cards and tabs
export const updateCounts = signal<Record<string, number>>({})

// each session's ticket status, shown beside it and never counted as unread
export const ticketStatuses = signal<Record<string, string>>({})

const COUNTS_MS = 30_000

let inFlight: Promise<void> | null = null
let loaded = false
const risers = new Set<(key: string, count: number) => void>()

// hears every session whose unread count went up, not the counts found on the first load
export function onUpdateCountsRise(listener: (key: string, count: number) => void): () => void {
  risers.add(listener)
  return () => { risers.delete(listener) }
}

export function loadUpdateCounts(): Promise<void> {
  inFlight ??= fetch('/api/cw/updates').then(res => readJson<{ counts?: Record<string, number>; statuses?: Record<string, string> }>(res))
    .then(({ counts = {}, statuses = {} }) => {
      if (JSON.stringify(statuses) !== JSON.stringify(ticketStatuses.value)) ticketStatuses.value = statuses
      // a new object only when a count moved, so every pill does not re-render each poll
      if (JSON.stringify(counts) === JSON.stringify(updateCounts.value)) { loaded = true; return }
      const risen = loaded ? risenCounts(updateCounts.value, counts) : []
      loaded = true
      updateCounts.value = counts
      for (const [key, count] of risen) for (const listener of risers) listener(key, count)
    })
    .catch(() => {})
    .finally(() => { inFlight = null })
  return inFlight
}

// started once by the app; the pills only read the signal. It keeps polling while the tab is hidden, so a new
// comment can still raise a notification
export function watchUpdateCounts(): () => void {
  void loadUpdateCounts()
  const timer = setInterval(() => { void loadUpdateCounts() }, COUNTS_MS)
  return () => clearInterval(timer)
}
