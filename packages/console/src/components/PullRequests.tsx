import { type FunctionComponent } from 'preact'
import { useState } from 'preact/hooks'
import { ActionButton, showToast } from '@forge-dev/ui'
import type { CWSession, FoundPullRequest } from '@forge-dev/core'
import { inkOf, soft } from '../config/types.js'
import { errorText, postJson } from '../config/api.js'
import { approvalNote, approveBlocker, mergeBlocker, prFacts, prStateColor, prStatus, pullRequestUrl, updatedText } from '../config/review.js'
import { loadReviewState, reviewKeyOf, reviewLoading } from '../hooks/useTaskReview.js'
import { useNow } from '../hooks/useNow.js'
import { AutoApprove } from './AutoApprove.js'
import { MergeDialog } from './MergeDialog.js'

// when GitHub was last read, and a click to read it again; it is read every minute while the tab is open
export const PullRequestsUpdated: FunctionComponent<{ session: CWSession; at: number }> = ({ session, at }) => {
  const now = useNow()
  const loading = reviewLoading.value.has(reviewKeyOf(session))
  return (
    <button
      type="button"
      class="inline-flex items-center cursor-pointer hover:text-ink"
      style={{ gap: '5px', border: 0, padding: 0, background: 'none', font: 'inherit', fontSize: '11.5px', color: 'var(--ink-3)' }}
      title="Read GitHub again"
      disabled={loading}
      onClick={() => { void loadReviewState(session, true) }}
    >
      {loading ? 'Updating…' : updatedText(at, now)}
      <span class={loading ? 'i-lucide-loader-circle animate-spin' : 'i-lucide-refresh-cw'} style={{ width: '11px', height: '11px' }} />
    </button>
  )
}

// a review ends in an approval: whoever opened the pull request merges it
const ApproveButton: FunctionComponent<{ session: CWSession; pr: FoundPullRequest }> = ({ session, pr }) => {
  const blocker = approveBlocker(pr)
  const approve = async () => {
    try {
      await postJson(pullRequestUrl(session, pr.number, 'approve'), { head: pr.headRefOid })
      showToast(`#${pr.number} approved`, 'success')
    } catch (err) {
      showToast(errorText(err), 'error')
    }
    await loadReviewState(session, true)
  }
  return <ActionButton size="sm" label={pr.viewer?.approval === 'latest' ? 'Approved' : 'Approve'} icon="i-lucide-check" disabled={blocker !== null} title={blocker ?? 'Approve on GitHub, without merging'} onClick={approve} />
}

// a task's or a review's pull requests: number and title linked to GitHub, their status and facts, and on the open ones Merge, or Approve in a review
export const PullRequests: FunctionComponent<{ session: CWSession; prs: FoundPullRequest[] }> = ({ session, prs }) => {
  const [merging, setMerging] = useState<FoundPullRequest | null>(null)
  return (
    <div class="flex flex-col" style={{ gap: '12px' }}>
      {prs.map(p => {
        const status = prStatus(p)
        const blocker = mergeBlocker(p)
        const approval = approvalNote(p)
        return (
          <div key={p.number} class="flex flex-col min-w-0" style={{ gap: '5px' }}>
            <a href={p.url} target="_blank" rel="noopener noreferrer" class="flex items-baseline min-w-0 hover:opacity-80" style={{ gap: '6px', fontSize: '12.5px', color: 'var(--ink)', textDecoration: 'none' }}>
              <span class="mono shrink-0" style={{ color: prStateColor(p), fontWeight: 600 }}>#{p.number}</span>
              <span class="truncate" title={p.title}>{p.title || 'Untitled'}</span>
            </a>
            <div class="flex items-center" style={{ gap: '8px' }}>
              <span class="shrink-0" style={{ padding: '3px 8px', borderRadius: '7px', fontSize: '11.5px', fontWeight: 600, lineHeight: 1.3, background: soft(status.token, 18), color: inkOf(status.token) }}>{status.label}</span>
              <span class="flex-1" />
              {p.state === 'OPEN' && session.type === 'review' && <ApproveButton session={session} pr={p} />}
              {p.state === 'OPEN' && session.type !== 'review' && <ActionButton size="sm" label="Merge" icon="i-lucide-git-merge" disabled={blocker !== null} title={blocker ?? `Merge into ${p.baseRefName}`} onClick={() => setMerging(p)} />}
            </div>
            <span style={{ fontSize: '11.5px', lineHeight: 1.4, color: 'var(--ink-2)' }}>{prFacts(p)}</span>
            {approval && <span style={{ fontSize: '11.5px', fontWeight: 600, color: inkOf(approval.token) }}>{approval.label}</span>}
          </div>
        )
      })}
      {session.type === 'review' && prs[0] && <AutoApprove session={session} pr={prs[0]} />}
      {merging && <MergeDialog session={session} pr={merging} onClose={() => setMerging(null)} />}
    </div>
  )
}
