import { type ComponentChildren, type FunctionComponent } from 'preact'
import { UsageMeter } from '@forge-dev/ui'
import { usageBars } from '../config/types.js'
import { usageFor } from '../hooks/useUsage.js'

const Row: FunctionComponent<{ children: ComponentChildren }> = ({ children }) => <div class="o-pg-limits">{children}</div>

const Note: FunctionComponent<{ warn?: boolean }> = ({ warn, children }) => (
  <span class="o-pg-sm" style={{ color: warn ? 'var(--orange-ink)' : undefined }}>{children}</span>
)

export const AccountLimits: FunctionComponent<{ account: string; harness: string }> = ({ account, harness }) => {
  const state = usageFor(account, harness)
  if (!state || state.state === 'not_connected') return null
  if (state.state === 'expired') return <Row><Note warn>Reconnect to see usage limits</Note></Row>
  if (state.state === 'error') return <Row><Note>Could not read the limits: {state.detail ?? 'the request failed'}</Note></Row>
  if (state.windows.length === 0) return null
  return (
    <Row>
      <UsageMeter bars={usageBars(state.windows)} />
      {state.stale && <Note>Last known values: {state.detail ?? 'the refresh failed'}</Note>}
    </Row>
  )
}
