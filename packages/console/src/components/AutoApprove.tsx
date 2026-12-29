import { type FunctionComponent } from 'preact'
import { showToast, ToggleSwitch } from '@forge-dev/ui'
import type { AutoApproveVerdict, CWSession, FoundPullRequest } from '@forge-dev/core'
import { inkOf, sessionDirOf, sessionKey } from '../config/types.js'
import { errorText } from '../config/api.js'
import { AUTO_TONE } from '../config/review.js'
import { autoApproves, setAutoApprove } from '../hooks/useAutoApprove.js'

const VERDICT: Record<AutoApproveVerdict['verdict'], { label: string; icon: string; token: string }> = {
  done: { label: 'Done', icon: 'i-lucide-check', token: '--green' },
  not_done: { label: 'Not done', icon: 'i-lucide-x', token: '--red' },
  unsure: { label: 'Not sure', icon: 'i-lucide-circle-help', token: '--orange' },
  nothing_asked: { label: 'Asks for nothing', icon: 'i-lucide-minus', token: '--ink-3' },
}

// a review's own switch, off at first, and what the last check found for each of the person's comments
export const AutoApprove: FunctionComponent<{ session: CWSession; pr: FoundPullRequest }> = ({ session, pr }) => {
  const view = autoApproves.value[sessionKey(session)]
  const can = pr.state === 'OPEN' && !pr.viewer?.author && pr.viewer?.approval !== 'latest'
  if (!can && !view?.detail && !view?.verdicts.length) return null
  return (
    <div class="flex flex-col" style={{ gap: '8px', marginTop: '12px', fontSize: '12px' }}>
      {can && (
        <label class="flex items-center justify-between" style={{ gap: '8px', color: 'var(--ink-2)' }} title="When new commits arrive, an agent checks each of your GitHub comments. Orky approves in your name, once, if all are done and the checks pass.">
          <span>Approve when my changes are in</span>
          <ToggleSwitch
            checked={view?.on ?? false}
            label="Approve when my changes are in"
            onChange={(on) => { setAutoApprove(session.project, sessionDirOf(session), on).catch((err: unknown) => showToast(errorText(err), 'error')) }}
          />
        </label>
      )}
      {view?.detail && <span role="status" style={{ fontSize: '11.5px', lineHeight: 1.4, color: inkOf(AUTO_TONE[view.state]) }}>{view.detail}</span>}
      {view && view.verdicts.length > 0 && (
        <ul class="flex flex-col" style={{ gap: '8px', listStyle: 'none', margin: 0, padding: 0 }}>
          {view.verdicts.map(v => {
            const look = VERDICT[v.verdict]
            return (
              <li key={v.id} class="flex min-w-0" style={{ gap: '7px' }}>
                <span class={`shrink-0 ${look.icon}`} role="img" aria-label={look.label} title={look.label} style={{ width: '13px', height: '13px', marginTop: '2px', color: inkOf(look.token) }} />
                <span class="flex flex-col min-w-0" style={{ gap: '2px' }}>
                  <a href={v.url} target="_blank" rel="noopener noreferrer" class="truncate hover:opacity-80" title={v.text} style={{ color: 'var(--ink)', textDecoration: 'none' }}>{v.text}</a>
                  {v.why && <span style={{ fontSize: '11.5px', lineHeight: 1.4, color: 'var(--ink-3)' }}>{v.why}</span>}
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
