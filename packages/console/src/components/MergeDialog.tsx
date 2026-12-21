import { type FunctionComponent } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { ActionButton, Modal, showToast } from '@forge-dev/ui'
import type { CWSession, FoundPullRequest, MergeMethod } from '@forge-dev/core'
import { sessionDirOf } from '../config/types.js'
import { errorText, postJson, requestJson } from '../config/api.js'
import { prFacts } from '../config/review.js'
import { loadReviewState } from '../hooks/useTaskReview.js'
import { inputValue } from './Field.js'

const METHOD_LABEL: Record<MergeMethod, string> = { merge: 'Merge commit', squash: 'Squash and merge', rebase: 'Rebase and merge' }

// merging cannot be undone, so it names the pull request, its base and how it merges first
export const MergeDialog: FunctionComponent<{ session: CWSession; pr: FoundPullRequest; onClose: () => void }> = ({ session, pr, onClose }) => {
  const [methods, setMethods] = useState<MergeMethod[] | null>(null)
  const [method, setMethod] = useState<MergeMethod | null>(null)
  const [error, setError] = useState<string | null>(null)
  const url = `/api/cw/pull-requests/${encodeURIComponent(session.project)}/${encodeURIComponent(sessionDirOf(session))}/${pr.number}/merge`

  useEffect(() => {
    let open = true
    requestJson<{ methods: MergeMethod[] }>('GET', url).then(
      (r) => { if (open) { setMethods(r.methods); setMethod(r.methods[0] ?? null) } },
      (err) => { if (open) setError(errorText(err)) },
    )
    return () => { open = false }
  }, [url])

  const merge = async () => {
    if (!method) return
    setError(null)
    try {
      const { merged } = await postJson<{ merged: boolean }>(url, { method, head: pr.headRefOid })
      showToast(merged ? `#${pr.number} merged into ${pr.baseRefName}` : `#${pr.number} is in the merge queue`, 'success')
      onClose()
    } catch (err) {
      setError(errorText(err))
    }
    void loadReviewState(session, true)
  }

  const footer = (
    <>
      <span class="flex-1" />
      <ActionButton label="Cancel" variant="secondary" onClick={onClose} />
      <ActionButton label={`Merge into ${pr.baseRefName}`} disabled={!method} onClick={merge} />
    </>
  )

  return (
    <Modal open title={`Merge #${pr.number}?`} onClose={onClose} footer={footer} width={460}>
      <div class="flex flex-col" style={{ gap: '10px', fontSize: '13.5px' }}>
        <p>{pr.title || 'Untitled'}</p>
        <p style={{ fontSize: '12.5px', color: 'var(--ink-2)' }}>{prFacts(pr)}</p>
        {methods && methods.length > 1 && method && (
          <select class="field" aria-label="Merge method" value={method} onChange={(e) => setMethod(inputValue(e) as MergeMethod)}>
            {methods.map(m => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}
          </select>
        )}
        {methods?.length === 1 && method && <p style={{ fontSize: '12.5px', color: 'var(--ink-2)' }}>{METHOD_LABEL[method]}</p>}
        {!methods && !error && <p style={{ fontSize: '12.5px', color: 'var(--ink-3)' }}>Reading how this repository merges…</p>}
        {error && <p role="alert" style={{ fontSize: '12.5px', color: 'var(--red-ink, var(--red))' }}>{error}</p>}
      </div>
    </Modal>
  )
}
