import type { AutoApproveView, CWSession, FoundPullRequest, TaskReviewState, CloseWarning } from '@forge-dev/core'
import { sessionDirOf } from './types.js'

export const pullRequestUrl = (s: CWSession, number: number, action: 'merge' | 'approve'): string =>
  `/api/cw/pull-requests/${encodeURIComponent(s.project)}/${encodeURIComponent(sessionDirOf(s))}/${number}/${action}`

// commits that exist only on this machine: the server's count when it knows one, or every task commit
export const unpushedCount = (s: TaskReviewState): number =>
  s.unpushed ?? s.commits ?? 0

const CHECKS_TEXT = { passing: 'checks pass', failing: 'checks failing', pending: 'checks running', none: '' } as const
const REVIEW_TEXT = { APPROVED: 'approved', CHANGES_REQUESTED: 'changes requested', REVIEW_REQUIRED: '' } as const

const reviewText = (p: FoundPullRequest): string => p.review ? REVIEW_TEXT[p.review] : ''

export interface PrStatus { label: string; token: string }

// the one thing to know about a pull request: what stops it from merging, or that nothing does
export function prStatus(p: FoundPullRequest): PrStatus {
  if (p.state === 'MERGED') return { label: 'Merged', token: '--purple' }
  if (p.state === 'CLOSED') return { label: 'Closed', token: '--red' }
  if (p.merge === 'conflicts') return { label: 'Conflicts', token: '--red' }
  if (p.isDraft) return { label: 'Draft', token: '--ink-3' }
  if (p.merge === 'ready') return { label: 'Ready to merge', token: '--green' }
  if (p.checks === 'failing') return { label: 'Checks failing', token: '--red' }
  if (p.review === 'CHANGES_REQUESTED') return { label: 'Changes requested', token: '--orange' }
  if (p.checks === 'pending') return { label: 'Checks running', token: '--blue' }
  if (p.merge === 'behind') return { label: 'Behind base', token: '--orange' }
  if (p.review === 'REVIEW_REQUIRED') return { label: 'Needs review', token: '--orange' }
  return { label: 'Open', token: '--blue' }
}

// why the Merge button is off, or null when GitHub lets it merge
export function mergeBlocker(p: FoundPullRequest): string | null {
  if (p.merge === 'ready') return null
  if (p.merge === 'checking') return 'GitHub is still working out whether it can merge'
  const { label } = prStatus(p)
  return label === 'Open' ? "The repository's rules do not let it merge yet" : `Not ready: ${label.toLowerCase()}`
}

// why the Approve button is off, or null when the person can approve
export function approveBlocker(p: FoundPullRequest): string | null {
  if (p.viewer?.author) return 'You opened this pull request, and GitHub does not let you approve your own'
  return p.viewer?.approval === 'latest' ? 'You approved its latest commit' : null
}

// the person's own approval in words, or null without one
export function approvalNote(p: FoundPullRequest): { label: string; token: string } | null {
  if (!p.viewer?.approval) return null
  return p.viewer.approval === 'latest' ? { label: 'Approved by you', token: '--green' } : { label: 'New commits since your approval', token: '--orange' }
}

export const AUTO_TONE: Record<AutoApproveView['state'], string> = {
  off: '--ink-3', waiting: '--ink-3', checking: '--blue', missing: '--orange', approved: '--green', error: '--red',
}

// a review's tag in the list: the approval, saying when it was automatic, or that the last check found something missing
export function reviewNote(p: FoundPullRequest, auto: AutoApproveView | undefined): { label: string; token: string } | null {
  if (p.viewer?.approval === 'latest' && auto?.state === 'approved' && auto.head === p.headRefOid) return { label: 'Approved automatically', token: '--green' }
  if (p.state === 'OPEN' && auto?.state === 'missing' && auto.head === p.headRefOid) return { label: 'Changes missing', token: '--orange' }
  return approvalNote(p)
}

const SETTLED: ReadonlySet<AutoApproveView['state']> = new Set(['approved', 'missing', 'error'])

// the reviews whose automatic check has just ended, one way or another
export function settledReviews(before: Record<string, AutoApproveView>, after: Record<string, AutoApproveView>): Array<[string, AutoApproveView]> {
  return Object.entries(after).filter(([key, v]) => SETTLED.has(v.state) && before[key]?.at !== v.at)
}

export const settledText = (v: AutoApproveView): string =>
  v.state === 'approved' ? 'approved, your changes are in' : v.state === 'missing' ? 'some of your changes are missing' : 'Orky could not check your changes'

// GitHub knows of no conflicts
const conflictFree = (p: FoundPullRequest) => p.merge !== null && p.merge !== 'conflicts' && p.merge !== 'checking'

// how long ago the pull requests were read
export function updatedText(at: number, now: number): string {
  const seconds = Math.max(0, Math.floor((now - at) / 1000))
  return seconds < 5 ? 'Updated just now' : seconds < 60 ? `Updated ${seconds} s ago` : `Updated ${Math.floor(seconds / 60)} min ago`
}

// a pull request in a few words, like #42 → uat
export const prShortLabel = (p: FoundPullRequest): string => `#${p.number} → ${p.baseRefName}`

// one pull request's facts after its title: base, review, conflicts, checks, author
export function prFacts(p: FoundPullRequest): string {
  return [`→ ${p.baseRefName}`, reviewText(p), conflictFree(p) ? 'no conflicts' : '', CHECKS_TEXT[p.checks], p.author ? `@${p.author}` : ''].filter(Boolean).join(' · ')
}

export function closeWarningText(warning: CloseWarning, state: TaskReviewState | null): string {
  switch (warning) {
    case 'uncommitted': {
      const n = state?.uncommitted ?? 0
      return `${n} file${n === 1 ? ' has' : 's have'} uncommitted changes. Closing deletes them.`
    }
    case 'unpushed': {
      const n = state ? unpushedCount(state) : 0
      return `${n} commit${n === 1 ? ' is' : 's are'} not pushed. ${n === 1 ? 'It stays' : 'They stay'} on ${state?.branch ?? 'the task branch'} on this machine only.`
    }
    case 'pr-open': {
      const number = state?.pr.status === 'found' ? state.pr.number : ''
      return `PR #${number} is still open. If changes are requested, reopening starts the agent without this conversation.`
    }
    case 'state-unknown':
      return "Orky could not read this task's changes."
  }
}
