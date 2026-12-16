import { signal } from '@preact/signals'
import { useCallback, useEffect, useState } from 'preact/hooks'
import type { UpdatesView } from '@forge-dev/core'
import { postJson, readJson } from '../config/api.js'

// unread updates per session key, shared by rows, lane cards and tabs
export const updateCounts = signal<Record<string, number>>({})

const COUNTS_MS = 30_000
const VIEW_MS = 30_000

let timer: ReturnType<typeof setInterval> | null = null
let watchers = 0

export async function loadUpdateCounts(): Promise<void> {
  try {
    const res = await fetch('/api/cw/updates')
    if (!res.ok) return
    const body = await res.json() as { counts?: Record<string, number> }
    updateCounts.value = body.counts ?? {}
  } catch {
    // the server restarting; the next poll catches up
  }
}

export function watchUpdateCounts(): () => void {
  watchers += 1
  if (watchers === 1) void loadUpdateCounts()
  if (!timer) timer = setInterval(() => { if (document.visibilityState === 'visible') void loadUpdateCounts() }, COUNTS_MS)
  return () => {
    watchers -= 1
    if (watchers === 0 && timer) { clearInterval(timer); timer = null }
  }
}

const base = (project: string, sessionDir: string) => `/api/cw/updates/${encodeURIComponent(project)}/${encodeURIComponent(sessionDir)}`

// one session's updates, polled while its tab is active
export function useSessionUpdates(project: string, sessionDir: string, enabled: boolean) {
  const [view, setView] = useState<UpdatesView | null>(null)
  const [checking, setChecking] = useState(false)

  const load = useCallback(async (fresh = false) => {
    const res = await fetch(`${base(project, sessionDir)}${fresh ? '?fresh=1' : ''}`)
    if (res.ok) setView(await readJson<UpdatesView>(res))
  }, [project, sessionDir])

  useEffect(() => {
    if (!enabled) return
    void load().catch(() => {})
    const t = setInterval(() => { if (document.visibilityState === 'visible') void load().catch(() => {}) }, VIEW_MS)
    return () => clearInterval(t)
  }, [load, enabled])

  const checkNow = async () => {
    setChecking(true)
    try { await load(true) } finally { setChecking(false) }
    void loadUpdateCounts()
  }

  const markSeen = async (ids: string[] | 'all') => {
    await postJson(`${base(project, sessionDir)}/seen`, ids === 'all' ? { all: true } : { ids })
    await load()
    void loadUpdateCounts()
  }

  const send = async (id: string) => {
    await postJson(`${base(project, sessionDir)}/send`, { id })
    await load()
    void loadUpdateCounts()
  }

  return { view, checking, checkNow, markSeen, send }
}
