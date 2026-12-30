import { type FunctionComponent } from 'preact'
import { createPortal } from 'preact/compat'
import { useEffect, useState } from 'preact/hooks'
import { showToast } from '@forge-dev/ui'
import type { CWSession, FoundPullRequest, MergeMethod } from '@forge-dev/core'
import { errorText, postJson, requestJson } from '../config/api.js'
import { prFacts, pullRequestUrl } from '../config/review.js'
import { Dlg } from '../shell/Dlg.js'
import { loadReviewState } from '../hooks/useTaskReview.js'

const METHOD_LABEL: Record<MergeMethod, string> = { merge: 'Merge commit', squash: 'Squash and merge', rebase: 'Rebase and merge' }

// merging cannot be undone, so it names the pull request, its base and how it merges first
export const MergeDialog: FunctionComponent<{ session: CWSession; pr: FoundPullRequest; onClose: () => void }> = ({ session, pr, onClose }) => {
  const [methods, setMethods] = useState<MergeMethod[] | null>(null)
  const [method, setMethod] = useState<MergeMethod | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const url = pullRequestUrl(session, pr.number, 'merge')

  useEffect(() => {
    let open = true
    requestJson<{ methods: MergeMethod[] }>('GET', url).then(
      (r) => { if (open) { setMethods(r.methods); setMethod(r.methods[0] ?? null) } },
      (err: unknown) => { if (open) setError(errorText(err)) },
    )
    return () => { open = false }
  }, [url])

  const merge = async () => {
    if (!method || busy) return
    setError(null)
    setBusy(true)
    try {
      const { merged } = await postJson<{ merged: boolean }>(url, { method, head: pr.headRefOid })
      showToast(merged ? `#${pr.number} merged into ${pr.baseRefName}` : `#${pr.number} is in the merge queue`, 'success')
      onClose()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
      void loadReviewState(session, true)
    }
  }

  return createPortal(
    <Dlg title={`Merge #${pr.number}`} onClose={onClose}>
      <div class="o-dl">
        <h2>Merge #{pr.number} into {pr.baseRefName}?</h2>
        <p>{pr.title || 'Untitled'}</p>
        <p class="o-sub">{prFacts(pr)}</p>
        {methods && methods.length > 1 && method && (
          <label class="o-lab">How it merges
            <select class="o-pick" value={method} onChange={e => setMethod(e.currentTarget.value as MergeMethod)}>{methods.map(m => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}</select>
          </label>
        )}
        {methods?.length === 1 && method && <p class="o-sub">{METHOD_LABEL[method]}</p>}
        {!methods && !error && <p class="o-sub" role="status">Reading how this repository merges</p>}
        {error && <p class="o-sub o-bad" role="alert">{error}</p>}
        <div class="o-end">
          <button type="button" class="o-btn o-bare" data-first onClick={onClose}>Cancel</button>
          <button type="button" class="o-btn o-main" disabled={!method || busy} onClick={() => { void merge() }}>{busy ? 'Merging' : `Merge into ${pr.baseRefName}`}</button>
        </div>
      </div>
    </Dlg>, document.body)
}
