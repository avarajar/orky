import { type FunctionComponent } from 'preact'
import { useState } from 'preact/hooks'
import type { FoundPullRequest } from '@forge-dev/core'
import { approvalNote, approveBlocker, mergeBlocker, prFacts, prStatus, updatedText } from '../config/review.js'
import { reviewEntries, reviewLoading } from '../hooks/useTaskReview.js'
import { useNow } from '../hooks/useNow.js'
import { approve } from '../session/run.js'
import { Tag } from '../shell/pieces.js'
import { isBusy } from '../state/actions.js'
import { loadReview, type SessionView } from '../state/live.js'
import { AutoApprove } from './AutoApprove.js'
import { MergeDialog } from './MergeDialog.js'
import { SecondOpinion } from './SecondOpinion.js'
import { Side } from './Side.js'

// when GitHub was last read, and a click to read it again
const Updated: FunctionComponent<{ s: SessionView; at: number }> = ({ s, at }) => {
  const now = useNow()
  const loading = reviewLoading.value.has(s.id)
  return <button type="button" class="o-txt" title="Read GitHub again" disabled={loading} onClick={() => { void loadReview(s.id, true) }}>{loading ? 'Reading' : updatedText(at, now)}</button>
}

// a review ends in an approval: whoever opened the pull request merges it
const Approve: FunctionComponent<{ s: SessionView; pr: FoundPullRequest }> = ({ s, pr }) => {
  const [sure, setSure] = useState(false)
  const no = approveBlocker(pr)
  const press = () => {
    if (!sure) return setSure(true)
    setSure(false)
    void approve(s, pr)
  }
  if (no) return <p class="o-sub">{no}.</p>
  return (
    <div class="o-acts">
      <button type="button" class="o-btn o-main" disabled={isBusy(`approve ${s.id} ${pr.number}`)} onClick={press}>{sure ? `Approve #${pr.number} on GitHub` : `Approve #${pr.number}`}</button>
      {sure && <button type="button" class="o-btn o-bare" onClick={() => setSure(false)}>Cancel</button>}
    </div>
  )
}

const One: FunctionComponent<{ s: SessionView; pr: FoundPullRequest; onMerge: () => void }> = ({ s, pr, onMerge }) => {
  const status = prStatus(pr)
  const note = approvalNote(pr)
  const no = mergeBlocker(pr)
  const open = pr.state === 'OPEN'
  return (
    <div class="o-prone">
      <a class="o-prt" href={pr.url} target="_blank" rel="noopener noreferrer"><b>#{pr.number}</b> {pr.title || 'Untitled'}</a>
      <p class="o-sub"><Tag token={status.token}>{status.label}</Tag> {note && <><Tag token={note.token}>{note.label}</Tag> </>}{prFacts(pr)}</p>
      {open && s.kind === 'review' && <Approve s={s} pr={pr} />}
      {open && s.kind !== 'review' && (no ? <p class="o-sub">{no}.</p> : <div class="o-acts"><button type="button" class="o-btn o-main" onClick={onMerge}>Merge into {pr.baseRefName}</button></div>)}
    </div>
  )
}

export const PullRequests: FunctionComponent<{ s: SessionView }> = ({ s }) => {
  const [merging, setMerging] = useState<FoundPullRequest | null>(null)
  const entry = reviewEntries.value[s.id]
  const pr = entry?.state?.pr
  if (!entry) return null
  return (
    <Side title={s.prs.length > 1 ? 'Pull requests' : 'Pull request'} aside={<Updated s={s} at={entry.at} />} class="o-gap">
      {!s.prs.length && <p class="o-sub">{entry.error ?? (pr?.status === 'unavailable' ? pr.reason : 'None yet')}</p>}
      {s.prs.map(p => <One key={p.number} s={s} pr={p} onMerge={() => setMerging(p)} />)}
      {s.kind === 'review' && s.prs[0] && <AutoApprove s={s} pr={s.prs[0]} />}
      {s.kind === 'task' && <SecondOpinion s={s} />}
      {merging && <MergeDialog session={s.cw} pr={merging} onClose={() => setMerging(null)} />}
    </Side>
  )
}
