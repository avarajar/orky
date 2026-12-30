import { signal } from '@preact/signals'
import type { CWSession, FoundPullRequest } from '@forge-dev/core'
import { showToast } from '@forge-dev/ui'
import { postJson } from '../config/api.js'
import { pickModel } from '../config/models.js'
import { pullRequestUrl } from '../config/review.js'
import { getHarnessStyle } from '../config/types.js'
import { agentConfig } from '../hooks/useModels.js'
import { refreshSessionStates } from '../hooks/useSessionStates.js'
import { act, draftOf, isBusy, launch, replyKey, setDraft, stopTerminal } from '../state/actions.js'
import { loadReview, loadSpaces, pathOf, sessionOf, splitKey, addSession, type SessionView } from '../state/live.js'
import { focusKey, go, setPane, small, toSession } from '../state/nav.js'
import { closeTerm, reconnect, termOf } from './terminals.js'

// What the session page can do to its session, besides replying.

export const runKey = (id: string): string => `run ${id}`
const arriving = signal<string | null>(null)
export const isRunning = (id: string): boolean => arriving.value === id || isBusy(runKey(id))

export const startAgent = (s: SessionView): Promise<unknown> => act(runKey(s.id), async () => {
  await launch(s.id)
  if (termOf(s.id, 'agent')?.state.value === 'over') reconnect(s.id, 'agent')
  if (s.archived) await loadSpaces()
})

// opening a paused session starts it, once per visit; one passed on the way with the arrows stays paused
const PASSING_MS = 400
export function arrive(id: string): (() => void) | undefined {
  const paused = () => { const s = sessionOf(id); return s && !s.live && !s.archived && s.kind !== 'login' ? s : null }
  if (!paused()) return undefined
  arriving.value = id
  const leave = () => { if (arriving.peek() === id) arriving.value = null }
  const timer = setTimeout(() => {
    const s = paused()
    if (s) void startAgent(s)
    leave()
  }, PASSING_MS)
  return () => { clearTimeout(timer); leave() }
}

// its screen is closed first, or it would keep a socket to a terminal that is gone
export const stopAgent = (s: SessionView): Promise<unknown> => act(runKey(s.id), async () => {
  closeTerm(s.id, 'agent')
  await stopTerminal(s.id)
  await refreshSessionStates()
}, s.harness === 'claude' ? 'Stopped. Its conversation stays' : 'Stopped')

export const restartAgent = (s: SessionView): Promise<unknown> => act(runKey(s.id), async () => {
  closeTerm(s.id, 'agent')
  await stopTerminal(s.id)
  await launch(s.id)
}, s.harness === 'claude' ? 'Restarted. Same conversation' : 'Restarted')

export function fillReply(id: string, text: string): void {
  setDraft(replyKey(id), { text })
  showReply(id)
}

export function addToReply(id: string, text: string): void {
  const now = draftOf(replyKey(id)).text
  setDraft(replyKey(id), { text: now && !/\s$/.test(now) ? `${now} ${text}` : now + text })
}

// a pane that covers the page gives way to the reply
export function showReply(id: string): void {
  if (small.value || matchMedia('(max-width: 899px)').matches) setPane(id, { open: false })
  setTimeout(() => focusKey('reply'))
}

export const remember = (s: SessionView, text: string): Promise<true | undefined> => act(`note ${s.id}`, async () => {
  const [project, sessionDir] = splitKey(s.id)
  await postJson('/api/kioku/remember', { project, sessionDir, text })
  return true as const
}, 'Asked the agent to keep it')

export interface RemoteLink { url: string; account: string | null }
export const remoteControl = (s: SessionView): Promise<RemoteLink | undefined> =>
  act(`remote ${s.id}`, () => postJson<RemoteLink>(`/api/cw/remote-control/${pathOf(s.id)}`, {}))

export const approve = (s: SessionView, pr: FoundPullRequest): Promise<unknown> => act(`approve ${s.id} ${pr.number}`, async () => {
  try {
    await postJson(pullRequestUrl(s.cw, pr.number, 'approve'), { head: pr.headRefOid })
  } finally {
    await loadReview(s.id, true)
  }
}, `#${pr.number} approved`)

export const secondOpinion = (s: SessionView, pr: FoundPullRequest, harness: string): Promise<unknown> => act(`second ${s.id}`, async () => {
  const model = pickModel('review', harness, agentConfig.value)
  const res = await fetch('/api/cw/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'review', project: s.cw.project, task: pr.url, account: s.account || undefined, harness, ...(model ? { model } : {}) }),
  })
  const out = await res.json().catch(() => ({})) as { session?: CWSession; error?: string }
  if (res.status === 409) {
    const open = `${s.cw.project}::review-pr-${pr.number}`
    if (!sessionOf(open)) throw new Error(out.error ?? `#${pr.number} already has a review`)
    return go(toSession(open))
  }
  if (!res.ok || !out.session) throw new Error(out.error ?? `Request failed (${res.status})`)
  const id = addSession(out.session)
  await launch(id)
  void loadSpaces()
  showToast(`${getHarnessStyle(harness).label} is reviewing #${pr.number}`, 'success', { label: 'Open', run: () => go(toSession(id)) })
})
