import type { FoundPullRequest, TaskReviewState } from '@forge-dev/core'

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

// one pull request's facts after its title: base, state, checks, review, author
export function prFacts(p: FoundPullRequest): string {
  return [`→ ${p.baseRefName}`, prStateLabel(p), CHECKS_TEXT[p.checks], reviewText(p), p.author ? `@${p.author}` : ''].filter(Boolean).join(' · ')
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
