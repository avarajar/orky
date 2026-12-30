import { type FunctionComponent } from 'preact'
import type { AutoApproveVerdict, FoundPullRequest } from '@forge-dev/core'
import { AUTO_TONE } from '../config/review.js'
import { autoApproves, setAutoApprove } from '../hooks/useAutoApprove.js'
import { Tag } from '../shell/pieces.js'
import { act, isBusy } from '../state/actions.js'
import type { SessionView } from '../state/live.js'

const VERDICT: Record<AutoApproveVerdict['verdict'], { label: string; token: string }> = {
  done: { label: 'Done', token: '--green' },
  not_done: { label: 'Not done', token: '--red' },
  unsure: { label: 'Not sure', token: '--orange' },
  nothing_asked: { label: 'Asks for nothing', token: '' },
}

// a review's own switch, off at first, and what the last check found for each of the person's comments
export const AutoApprove: FunctionComponent<{ s: SessionView; pr: FoundPullRequest }> = ({ s, pr }) => {
  const view = autoApproves.value[s.id]
  const can = pr.state === 'OPEN' && !pr.viewer?.author && pr.viewer?.approval !== 'latest'
  if (!can && !view?.detail && !view?.verdicts.length) return null
  const key = `auto ${s.id}`
  const on = view?.on ?? false
  return (
    <div class="o-autobox">
      {can && (
        <label class="o-mrow o-auto">
          <span class="o-ml">Approve when my changes are in<small>{on ? 'An agent checks your comments when new commits arrive' : 'Off. Approves once, in your name'}</small></span>
          <input
            type="checkbox" role="switch" class="o-sw" aria-label="Approve when my changes are in" checked={on} disabled={isBusy(key)}
            onChange={(e) => { const next = e.currentTarget.checked; void act(key, () => setAutoApprove(s.cw.project, s.dir, next)) }}
          />
        </label>
      )}
      {view?.detail && <p class="o-sub" role="status">{AUTO_TONE[view.state] !== '--ink-3' && <Tag token={AUTO_TONE[view.state]}>{view.state === 'missing' ? 'Changes missing' : view.state === 'approved' ? 'Approved' : view.state === 'checking' ? 'Checking' : 'Not checked'}</Tag>} {view.detail}</p>}
      {view && view.verdicts.length > 0 && (
        <ul class="o-verdicts" aria-label="Your comments">
          {view.verdicts.map(v => (
            <li key={v.id}>
              <Tag token={VERDICT[v.verdict].token}>{VERDICT[v.verdict].label}</Tag>
              <span><a href={v.url} target="_blank" rel="noopener noreferrer">{v.text}</a>{v.why && <small>{v.why}</small>}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
