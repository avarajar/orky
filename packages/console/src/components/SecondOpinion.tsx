import { type FunctionComponent } from 'preact'
import { useState } from 'preact/hooks'
import { reviewerHarnesses } from '../config/models.js'
import { prShortLabel } from '../config/review.js'
import { getHarnessStyle } from '../config/types.js'
import { harnesses } from '../hooks/useHarnesses.js'
import { agentConfig } from '../hooks/useModels.js'
import { secondOpinion } from '../session/run.js'
import { isBusy } from '../state/actions.js'
import type { SessionView } from '../state/live.js'

// a review of the task's pull request by another harness, whose blind spots differ from the author's
export const SecondOpinion: FunctionComponent<{ s: SessionView }> = ({ s }) => {
  const [picked, setPicked] = useState('')
  const [number, setNumber] = useState(0)
  const doctor = harnesses.value?.available ? harnesses.value.doctor : null
  const options = reviewerHarnesses(doctor, s.account, s.harness, agentConfig.value)
  const harness = options.includes(picked) ? picked : options[0]
  const open = s.prs.filter(p => p.state === 'OPEN')
  const pr = open.find(p => p.number === number) ?? open[0]
  const busy = isBusy(`second ${s.id}`)
  if (!doctor) return null
  const hint = !options.length ? `Connect another agent to ${s.account || 'this account'} on Accounts to get one.`
    : !s.prs.length ? 'It needs a pull request: the review reads its diff.'
    : !pr ? 'Its pull requests are closed, so nothing is left to review.' : null
  return (
    <div class="o-second">
      <p class="o-ml">Second opinion<small>{hint ?? 'Another agent reviews it from scratch'}</small></p>
      {!hint && pr && harness && (
        <div class="o-acts">
          {open.length > 1 && <select class="o-pick" aria-label="Pull request to review" value={pr.number} onChange={e => setNumber(Number(e.currentTarget.value))}>{open.map(p => <option key={p.number} value={p.number}>{prShortLabel(p)}</option>)}</select>}
          {options.length > 1 && <select class="o-pick" aria-label="Who reviews it" value={harness} onChange={e => setPicked(e.currentTarget.value)}>{options.map(name => <option key={name} value={name}>{getHarnessStyle(name).label}</option>)}</select>}
          <button type="button" class="o-btn" disabled={busy} onClick={() => { void secondOpinion(s, pr, harness) }}>{busy ? 'Starting' : options.length > 1 ? 'Ask' : `Ask ${getHarnessStyle(harness).label}`}</button>
        </div>
      )}
    </div>
  )
}
