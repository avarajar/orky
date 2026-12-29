import { signal } from '@preact/signals'
import type { AutoApproveView } from '@forge-dev/core'
import { readJson, requestJson } from '../config/api.js'
import { settledReviews } from '../config/review.js'

// each review's "Approve when my changes are in", by session key
export const autoApproves = signal<Record<string, AutoApproveView>>({})

const POLL_MS = 20_000
let loaded = false
// a reading asked for before a switch was flipped would put the old value back
let writes = 0

export async function loadAutoApproves(onSettled?: (key: string, view: AutoApproveView) => void): Promise<void> {
  const before = writes
  const { reviews = {} } = await readJson<{ reviews?: Record<string, AutoApproveView> }>(await fetch('/api/cw/auto-approve'))
  if (before !== writes || JSON.stringify(reviews) === JSON.stringify(autoApproves.value)) { loaded = true; return }
  const settled = loaded ? settledReviews(autoApproves.value, reviews) : []
  loaded = true
  autoApproves.value = reviews
  for (const [key, view] of settled) onSettled?.(key, view)
}

// it keeps polling while the tab is hidden, so an approval can still raise a notification
export function watchAutoApproves(onSettled: (key: string, view: AutoApproveView) => void): () => void {
  const load = () => { void loadAutoApproves(onSettled).catch(() => {}) }
  load()
  const timer = setInterval(load, POLL_MS)
  return () => clearInterval(timer)
}

export async function setAutoApprove(project: string, sessionDir: string, on: boolean): Promise<void> {
  writes++
  const view = await requestJson<AutoApproveView>('PUT', `/api/cw/auto-approve/${encodeURIComponent(project)}/${encodeURIComponent(sessionDir)}`, { on })
  writes++
  autoApproves.value = { ...autoApproves.value, [`${project}::${sessionDir}`]: view }
}
