import { type FunctionComponent } from 'preact'
import { useState } from 'preact/hooks'
import { ActionButton, showToast } from '@forge-dev/ui'
import type { CWSession, FoundPullRequest } from '@forge-dev/core'
import { getHarnessStyle } from '../config/types.js'
import { pickModel, reviewerHarnesses } from '../config/models.js'
import { errorText, readJson } from '../config/api.js'
import { harnesses } from '../hooks/useHarnesses.js'
import { agentConfig } from '../hooks/useModels.js'
import { requestSession } from '../state/moduleNav.js'
import { inputValue } from './Field.js'
import { prShortLabel } from '../config/review.js'

// a review of the task's pull request by another harness, whose blind spots differ from the author's
export const SecondOpinion: FunctionComponent<{ session: CWSession; prs: FoundPullRequest[] }> = ({ session, prs }) => {
  const [starting, setStarting] = useState(false)
  const [picked, setPicked] = useState('')
  const [pickedPr, setPickedPr] = useState(0)
  const response = harnesses.value
  const doctor = response?.available ? response.doctor : null
  const author = session.harness ?? 'claude'
  const options = reviewerHarnesses(doctor, session.account, author, agentConfig.value)
  const harness = options.includes(picked) ? picked : options[0] ?? ''
  // only an open pull request has something left to review
  const open = prs.filter(p => p.state === 'OPEN')
  const found = open.find(p => p.number === pickedPr) ?? open[0] ?? null

  const start = async () => {
    if (!found || !harness) return
    setStarting(true)
    try {
      const model = pickModel('review', harness, agentConfig.value)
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
    : prs.length > 0 && !found ? 'Its pull requests are merged or closed: nothing left to review.'
    : !found ? 'Open a pull request first: the review reads its diff.'
    : null

  return (
    <div class="flex flex-col" style={{ gap: '6px' }}>
      {open.length > 1 && found && (
        <select class="field" aria-label="Pull request to review" style={{ height: '32px', fontSize: '12.5px' }} value={found.number} onChange={(e) => setPickedPr(Number(inputValue(e)))}>
          {open.map(p => <option key={p.number} value={p.number}>{prShortLabel(p)}</option>)}
        </select>
      )}
      <div class="flex items-center" style={{ gap: '6px' }}>
        {options.length > 1 && (
          <select class="field" aria-label="Reviewer harness" style={{ width: 'auto', height: '32px', fontSize: '12.5px', padding: '0 24px 0 9px' }} value={harness} onChange={(e) => setPicked(inputValue(e))}>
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
