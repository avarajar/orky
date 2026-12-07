import { signal } from '@preact/signals'
import type { InfraStatus } from '@forge-dev/core'
import { requestJson } from '../config/api.js'

export const infra = signal<InfraStatus | null>(null)

// the sidebar only needs a hint, so it polls slowly; the page asks more often while it is open
const SLOW_MS = 5 * 60_000
const FAST_MS = 30_000

let inFlight: Promise<void> | null = null
let timer: ReturnType<typeof setInterval> | null = null
let pageOpen = 0

export function loadInfra(fresh = false): Promise<void> {
  if (inFlight && !fresh) return inFlight
  inFlight = requestJson<InfraStatus>('GET', `/api/infra/status${fresh ? '?fresh=1' : ''}`)
    .then((status) => { if (JSON.stringify(status) !== JSON.stringify(infra.value)) infra.value = status })
    // a team-mode server has no /api/infra; the sidebar then shows nothing
    .catch(() => {})
    .finally(() => { inFlight = null })
  return inFlight
}

function schedule(): void {
  if (timer) clearInterval(timer)
  timer = setInterval(() => { if (document.visibilityState === 'visible') void loadInfra() }, pageOpen > 0 ? FAST_MS : SLOW_MS)
}

export function watchInfra(): void {
  if (!infra.value) void loadInfra()
  if (!timer) schedule()
}

export function watchInfraPage(): () => void {
  pageOpen += 1
  void loadInfra(true)
  schedule()
  return () => {
    pageOpen -= 1
    schedule()
  }
}
