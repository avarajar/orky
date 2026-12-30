import { signal } from '@preact/signals'
import type { CWSession, TaskReviewState } from '@forge-dev/core'
import { sessionDirOf, keyOf } from '../config/types.js'

type ReviewAnswer = { state: TaskReviewState; error: null } | { state: null; error: string }
// at: when the answer arrived
export type ReviewEntry = ReviewAnswer & { at: number }

export const reviewEntries = signal<Record<string, ReviewEntry>>({})
// the sessions whose state is being read now
export const reviewLoading = signal<ReadonlySet<string>>(new Set())

const inFlight = new Map<string, Promise<ReviewEntry>>()

// Each review state runs git and gh (about a second), and the task list asks for one per row at once. A browser
// keeps six connections per host, so without a cap every other request (MCPs, banners, Kioku) waits behind them.
// Three at a time leave the rest free; an opened task's request (fresh) goes to the front of the line.
const MAX_CONCURRENT = 3
let running = 0
const waiting: Array<{ key: string; go: () => void }> = []

function slot(key: string, first: boolean): Promise<void> {
  if (running < MAX_CONCURRENT) {
    running++
    return Promise.resolve()
  }
  return new Promise((resolve) => {
    const entry = { key, go: () => { running++; resolve() } }
    if (first) waiting.unshift(entry)
    else waiting.push(entry)
  })
}

// a task opened while its row's request is still in line moves it to the front
function promote(key: string): void {
  const at = waiting.findIndex(w => w.key === key)
  if (at > 0) waiting.unshift(...waiting.splice(at, 1))
}

function release(): void {
  running--
  waiting.shift()?.go()
}

export function loadReviewState(session: CWSession, fresh = false, first = fresh): Promise<ReviewEntry> {
  const key = keyOf(session)
  const pending = inFlight.get(key)
  if (pending && !fresh) {
    if (first) promote(key)
    return pending
  }

  const url = `/api/cw/review-state/${encodeURIComponent(session.project)}/${encodeURIComponent(sessionDirOf(session))}${fresh ? '?fresh=1' : ''}`
  const request: Promise<ReviewEntry> = slot(key, first)
    .then(() => fetch(url).finally(release))
    .then(async (res): Promise<ReviewAnswer> => res.ok
      ? { state: await res.json() as TaskReviewState, error: null }
      : { state: null, error: `Orky could not read this task (HTTP ${res.status})` })
    .catch((): ReviewAnswer => ({ state: null, error: 'Could not reach the Orky server' }))
    .then((answer) => {
      const entry: ReviewEntry = { ...answer, at: Date.now() }
      reviewEntries.value = { ...reviewEntries.value, [key]: entry }
      if (inFlight.get(key) === request) {
        inFlight.delete(key)
        reviewLoading.value = new Set(inFlight.keys())
      }
      return entry
    })
  inFlight.set(key, request)
  reviewLoading.value = new Set(inFlight.keys())
  return request
}
