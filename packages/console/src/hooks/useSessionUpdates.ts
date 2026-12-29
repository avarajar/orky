import { signal } from '@preact/signals'
import { useCallback, useEffect, useState } from 'preact/hooks'
import type { UpdatesView } from '@forge-dev/core'
import { postJson, readJson } from '../config/api.js'
import { risenCounts } from '../config/updates.js'

// unread updates per session key, shared by rows, lane cards and tabs
export const updateCounts = signal<Record<string, number>>({})

// each session's ticket status, shown beside it and never counted as unread
export const ticketStatuses = signal<Record<string, string>>({})

const COUNTS_MS = 30_000
// sources are read every 2–3 minutes, so the open panel needs no faster poll
const VIEW_MS = 60_000

let inFlight: Promise<void> | null = null
let loaded = false
const risers = new Set<(key: string, count: number) => void>()

// a session whose drawer should open once its tab shows, from a notification or a lane card
export const updatesDrawerFor = signal<string | null>(null)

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

const base = (project: string, sessionDir: string) => `/api/cw/updates/${encodeURIComponent(project)}/${encodeURIComponent(sessionDir)}`

// one session's updates, polled while its tab is active
export function useSessionUpdates(project: string, sessionDir: string, enabled: boolean) {
  const [view, setView] = useState<UpdatesView | null>(null)
  const [checking, setChecking] = useState(false)

  const load = useCallback(async (fresh = false) => {
    setView(await readJson<UpdatesView>(await fetch(`${base(project, sessionDir)}${fresh ? '?fresh=1' : ''}`)))
  }, [project, sessionDir])

  useEffect(() => {
    if (!enabled) return
    void load().catch(() => {})
    const t = setInterval(() => { if (document.visibilityState === 'visible') void load().catch(() => {}) }, VIEW_MS)
    return () => clearInterval(t)
  }, [load, enabled])

  const refresh = async (fresh = false) => {
    await load(fresh)
    void loadUpdateCounts()
  }

  const checkNow = async () => {
    setChecking(true)
    try { await refresh(true) } finally { setChecking(false) }
  }

  const markSeen = async (ids: string[] | 'all') => {
    await postJson(`${base(project, sessionDir)}/seen`, ids === 'all' ? { all: true } : { ids })
    await refresh()
  }

  const send = async (id: string) => {
    await postJson(`${base(project, sessionDir)}/send`, { id })
    await refresh()
  }

  return { view, checking, checkNow, markSeen, send }
}

export type SessionUpdatesState = ReturnType<typeof useSessionUpdates>
