import { fullTitle } from '../../config/words.js'
import { SessionName } from '../pieces.js'
import { type FunctionComponent } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import type { TaskReviewState } from '@forge-dev/core'
import { closeWarningText } from '../../config/review.js'
import { loadReviewState } from '../../hooks/useTaskReview.js'
import { act, finish, isBusy } from '../../state/actions.js'
import { hasGit, sessionOf } from '../../state/live.js'
import { dialog, dropTab, type Dialog } from '../../state/nav.js'
import { Dlg } from '../Dlg.js'

// what closing would take is read first, and said before you decide
export const Done: FunctionComponent<{ d: Extract<Dialog, { type: 'done' }> }> = ({ d }) => {
  const s = sessionOf(d.id)
  const git = s ? hasGit(s) : false
  const [read, setRead] = useState<{ state: TaskReviewState | null; error: string | null } | null>(git ? null : { state: null, error: null })
  const close = () => { dialog.value = null }
  useEffect(() => { if (s && git) void loadReviewState(s.cw, true).then(setRead) }, [d.id])
  if (!s) return null

  const warnings = !git || !read ? [] : read.state ? read.state.closeWarnings : ['state-unknown' as const]
  const losing = warnings.includes('uncommitted')
  const key = `done ${s.id}`
  const run = async () => {
    const ok = await act(key, async () => { await finish(s); return true }, `${fullTitle(s)} is done`)
    if (!ok) return
    close()
    dropTab(s.id, true)
  }
  return (
    <Dlg title="Mark as done" onClose={close}>
      <div class="o-dl">
        <h2>{losing ? 'This deletes work you have not saved' : 'Mark this session as done?'}</h2>
        <p><SessionName s={s} /></p>
        {!read && <p class="o-sub" role="status">Checking what it still has</p>}
        {read && !warnings.length && <p class="o-sub">{git ? 'Its work is safe. The worktree goes away and the branch stays.' : 'It leaves the list and its agent stops.'}</p>}
        {warnings.length > 0 && <ul class="o-warns">{warnings.map(w => <li key={w} class={w === 'uncommitted' ? 'o-bad' : ''}>{closeWarningText(w, read?.state ?? null)}</li>)}</ul>}
        {read?.error && <p class="o-sub">{read.error}</p>}
        <div class="o-end">
          <button type="button" class="o-btn o-bare" data-first onClick={close}>Cancel</button>
          <button type="button" class={`o-btn ${losing ? 'o-danger' : 'o-main'}`} disabled={!read || isBusy(key)} onClick={() => { void run() }}>
            {isBusy(key) ? 'Closing' : losing ? 'Delete the changes and close' : 'Mark as done'}
          </button>
        </div>
      </div>
    </Dlg>
  )
}
