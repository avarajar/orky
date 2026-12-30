import { type FunctionComponent } from 'preact'
import { useEffect } from 'preact/hooks'
import type { AccountUsage, UsageWindow } from '@forge-dev/core'
import { spanText, warmTone, windowPace } from '../../config/limits.js'
import { formatReset, getHarnessStyle } from '../../config/types.js'
import { loadUsage, usage } from '../../hooks/useUsage.js'
import { useNow } from '../../hooks/useNow.js'
import { dialog, go, toPage } from '../../state/nav.js'
import { Dlg } from '../Dlg.js'
import { Meter } from '../pieces.js'

const Window: FunctionComponent<{ w: UsageWindow; old: boolean; now: number }> = ({ w, old, now }) => {
  const pace = windowPace(w, now)
  const facts = [formatReset(w.resetsAt, now), pace && (pace.ahead ? 'ahead of pace' : 'under pace'), old && 'last reading'].filter(Boolean).join(', ')
  return (
    <div class="o-limrow" style={old ? { opacity: .7 } : undefined}>
      <span>{w.label}{w.scope ? `, ${w.scope}` : ''}</span>
      <span class="o-limbar">
        <Meter percent={w.percent} />
        {pace && <i class="o-pace" style={{ left: `${pace.elapsed * 100}%` }} aria-hidden="true" />}
      </span>
      <b style={{ color: w.percent >= 80 ? `var(${warmTone(w.percent)})` : undefined }}>{Math.round(w.percent)}%</b>
      <small>{facts}{!old && pace?.runsOutMs != null && <span class="o-bad">. Runs out in about {spanText(pace.runsOutMs)}</span>}</small>
    </div>
  )
}

const Account: FunctionComponent<{ u: AccountUsage; now: number }> = ({ u, now }) => {
  const failed = u.state !== 'ok'
  return (
    <section>
      <h3>{u.account} <span>{getHarnessStyle(u.harness).label}</span></h3>
      {failed && <p class="o-sub">Its limits could not be read{u.detail ? `: ${u.detail}` : ''}</p>}
      {u.windows.map(w => <Window key={`${w.label} ${w.scope}`} w={w} old={failed || Boolean(u.stale)} now={now} />)}
      {!failed && !u.windows.length && <p class="o-sub">It reports no limits</p>}
    </section>
  )
}

export const Limits: FunctionComponent = () => {
  const now = useNow()
  const answer = usage.value
  const close = () => { dialog.value = null }
  useEffect(() => { void loadUsage() }, [])
  return (
    <Dlg title="Limits" class="o-limits" onClose={close}>
      <div class="o-dl">
        <h2>Limits</h2>
        <p>The mark on each bar is how much of the window has passed.</p>
        {!answer && <p class="o-sub">Reading them</p>}
        {answer && !answer.available && <p class="o-sub">{answer.reason}</p>}
        {answer?.available && answer.usage.map(u => <Account key={`${u.account}/${u.harness}`} u={u} now={now} />)}
        {answer?.available && !answer.usage.length && <p class="o-sub">No account reports limits yet.</p>}
        <div class="o-end">
          <button type="button" class="o-btn o-bare" onClick={() => go(toPage('accounts'))}>See accounts</button>
          <button type="button" class="o-btn o-main" data-first onClick={close}>Done</button>
        </div>
      </div>
    </Dlg>
  )
}
