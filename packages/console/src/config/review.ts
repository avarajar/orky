import type { AutoApproveView, CWSession, FoundPullRequest, TaskReviewState } from '@forge-dev/core'
import { sessionDirOf } from './types.js'

export const pullRequestUrl = (s: CWSession, number: number, action: 'merge' | 'approve'): string =>
  `/api/cw/pull-requests/${encodeURIComponent(s.project)}/${encodeURIComponent(sessionDirOf(s))}/${number}/${action}`

// commits that exist only on this machine: the server's count when it knows one, or every task commit
export const unpushedCount = (s: TaskReviewState): number =>
  s.unpushed ?? s.commits ?? 0

const PR_STATE_LABEL = { OPEN: 'open', MERGED: 'merged', CLOSED: 'closed' } as const
const CHECKS_MARK = { passing: '✓', failing: '✗', pending: '…', none: '' } as const
const CHECKS_TEXT = { passing: 'checks pass', failing: 'checks failing', pending: 'checks running', none: '' } as const
const REVIEW_TEXT = { APPROVED: 'approved', CHANGES_REQUESTED: 'changes requested', REVIEW_REQUIRED: '' } as const
const STATE_COLOR = { open: 'var(--green)', draft: 'var(--ink-3)', merged: 'var(--purple)', closed: 'var(--red)' } as const

export const prStateLabel = (p: FoundPullRequest): keyof typeof STATE_COLOR => p.state === 'OPEN' && p.isDraft ? 'draft' : PR_STATE_LABEL[p.state]
export const prStateColor = (p: FoundPullRequest): string => STATE_COLOR[prStateLabel(p)]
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

// the full change line shown in the task detail
export function reviewSummary(s: TaskReviewState): string {
  if (s.workspace === 'missing') return 'Workspace not created yet'
  if (s.closeWarnings.includes('state-unknown') && s.branch === null) return 'Changes unknown'

  const parts: string[] = []
  if (s.diff && s.diff.files > 0) {
    parts.push(`+${s.diff.insertions} −${s.diff.deletions} · ${s.diff.files} file${s.diff.files === 1 ? '' : 's'}`)
  }
  if (s.uncommitted > 0) parts.push(`${s.uncommitted} uncommitted`)
  const unpushed = unpushedCount(s)
  if (unpushed > 0) parts.push(`${unpushed} unpushed`)
  if (s.pr.status === 'found') {
    parts.push(`PR #${s.pr.number} ${prStateLabel(s.pr)}`)
    if (s.pr.checks !== 'none') parts.push(`checks ${CHECKS_MARK[s.pr.checks]}`)
    parts.push(reviewText(s.pr))
  }

  if (parts.some(Boolean)) return parts.filter(Boolean).join(' · ')
  return s.workspace === 'ready' ? 'No changes yet' : ''
}

// one pull request's facts after its title: base, review, conflicts, checks, author
export function prFacts(p: FoundPullRequest): string {
  return [`→ ${p.baseRefName}`, reviewText(p), conflictFree(p) ? 'no conflicts' : '', CHECKS_TEXT[p.checks], p.author ? `@${p.author}` : ''].filter(Boolean).join(' · ')
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

// one short line for a task row
export function rowStatus(s: TaskReviewState): string {
  if (s.workspace === 'missing') return 'not created yet'
  // several pull requests of one branch, like one to dev and one to uat
  if (s.prs.length > 1) {
    const shown = s.prs.slice(0, 2).map(p => `${prShortLabel(p)} ${prStateLabel(p)}`)
    return [...shown, s.prs.length > 2 ? `+${s.prs.length - 2} more` : ''].filter(Boolean).join(' · ')
  }
  if (s.pr.status === 'found') {
    return [`PR #${s.pr.number} ${prStateLabel(s.pr)}`, CHECKS_TEXT[s.pr.checks]].filter(Boolean).join(' · ')
  }
  const parts: string[] = []
  if (s.diff && s.diff.files > 0) parts.push(plural(s.diff.files, 'file'))
  if (s.commits) parts.push(plural(s.commits, 'commit'))
  const unpushed = unpushedCount(s)
  if (unpushed > 0 && s.commits) parts.push(`${unpushed} unpushed`)
  if (s.uncommitted > 0) parts.push(`${s.uncommitted} uncommitted`)
  return parts.length > 0 ? parts.join(' · ') : 'no changes yet'
}
