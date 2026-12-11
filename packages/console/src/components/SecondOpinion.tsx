import { type FunctionComponent } from 'preact'
import { useState } from 'preact/hooks'
import { ActionButton, showToast } from '@forge-dev/ui'
import type { CWSession, PullRequestInfo } from '@forge-dev/core'
import { getHarnessStyle } from '../config/types.js'
import { pickModel, reviewerHarnesses } from '../config/models.js'
import { errorText, readJson } from '../config/api.js'
import { harnesses } from '../hooks/useHarnesses.js'
import { startDefaults } from '../hooks/useModels.js'
import { requestSession } from '../state/moduleNav.js'

// a review of the task's pull request by another harness, whose blind spots differ from the author's
export const SecondOpinion: FunctionComponent<{ session: CWSession; pr: PullRequestInfo | null }> = ({ session, pr }) => {
  const [starting, setStarting] = useState(false)
  const [picked, setPicked] = useState('')
  const response = harnesses.value
  const doctor = response?.available ? response.doctor : null
  const author = session.harness ?? 'claude'
  const options = reviewerHarnesses(doctor, session.account, author, startDefaults.value)
  const harness = options.includes(picked) ? picked : options[0] ?? ''
  const found = pr?.status === 'found' ? pr : null

  const start = async () => {
    if (!found || !harness) return
    setStarting(true)
    try {
      const model = pickModel('review', harness, startDefaults.value)
      const res = await fetch('/api/cw/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'review', project: session.project, task: found.url, account: session.account || undefined, harness, ...(model ? { model } : {}) }),
      })
      // a review of this pull request is already open: go to it
      if (res.status === 409) {
        requestSession(session.project, `review-pr-${found.number}`)
        return
      }
      const result = await readJson<{ ok: boolean; session?: CWSession }>(res)
      showToast(`${getHarnessStyle(harness).label} is reviewing #${found.number}`, 'success')
      if (result.session?.sessionDir) requestSession(result.session.project, result.session.sessionDir)
    } catch (err) {
      showToast(errorText(err), 'error')
    } finally {
      setStarting(false)
    }
  }

  const hint = !doctor ? null
    : options.length === 0 ? `Connect another harness to ${session.account || 'this account'} on Accounts to get a second opinion.`
    : !found ? 'Open a pull request first: the review reads its diff.'
    : null

  return (
    <div class="flex flex-col" style={{ gap: '6px' }}>
      <div class="flex items-center" style={{ gap: '6px' }}>
        {options.length > 1 && (
          <select class="field" aria-label="Reviewer harness" style={{ width: 'auto', height: '32px', fontSize: '12.5px', padding: '0 24px 0 9px' }} value={harness} onChange={(e) => setPicked((e.target as HTMLSelectElement).value)}>
            {options.map(name => <option key={name} value={name}>{getHarnessStyle(name).label}</option>)}
          </select>
        )}
        <span class="flex-1 min-w-0">
          <ActionButton
            label={harness ? `Second opinion · ${getHarnessStyle(harness).label}` : 'Second opinion'}
            block
            loading={starting}
            disabled={!found || !harness}
            onClick={start}
          />
        </span>
      </div>
      {hint && <p style={{ fontSize: '11.5px', color: 'var(--ink-3)', lineHeight: 1.4 }}>{hint}</p>}
    </div>
  )
}
