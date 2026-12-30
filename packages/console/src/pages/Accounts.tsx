import { type ComponentChildren, type FunctionComponent } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { ActionButton, showToast } from '@forge-dev/ui'
import type { CWDoctorAccount, CWSession } from '@forge-dev/core'
import { findCell, getHarnessStyle } from '../config/types.js'
import { harnesses, loadHarnesses, supportsIn } from '../hooks/useHarnesses.js'
import { AccountCell, cellDetailLine, cellView } from '../components/AccountCell.js'
import { AccountLimits } from '../components/AccountLimits.js'
import { watchUsage } from '../hooks/useUsage.js'
import { DeviceLoginPanel } from '../components/DeviceLoginPanel.js'
import { AddAccountForm } from '../components/AddAccountForm.js'
import { PageHeader } from '../components/PageHeader.js'
import { dialog } from '../state/nav.js'
import type { ProjectMap } from '../config/quickStart.js'

interface AccountsProps {
  projects: ProjectMap
  onOpenSession: (session: CWSession) => void
  onAccountsChanged: () => void
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])

// a doctor notice, toned by how much it matters
const Notice: FunctionComponent<{ tone: 'orange' | 'red'; children: ComponentChildren }> = ({ tone, children }) => (
  <div role="status" class={`o-pg-note o-pg-${tone} flex items-start`} style={{ gap: '10px' }}>
    <span class={`${tone === 'red' ? 'i-lucide-octagon-alert' : 'i-lucide-triangle-alert'} shrink-0`} aria-hidden="true" style={{ width: '16px', height: '16px', marginTop: '1px' }} />
    <span>{children}</span>
  </div>
)

const RemoveAccount: FunctionComponent<{ account: string; onRemoved: () => void }> = ({ account, onRemoved }) => {
  const [confirming, setConfirming] = useState(false)

  const remove = async () => {
    try {
      const res = await fetch(`/api/cw/accounts/${encodeURIComponent(account)}`, { method: 'DELETE' })
      const result = await res.json() as { ok: boolean; error?: string }
      if (result.ok) {
        showToast(`Account "${account}" removed`, 'info')
        onRemoved()
      } else {
        showToast(result.error ?? 'Failed to remove account', 'error')
      }
    } catch {
      showToast('Failed to remove account', 'error')
    } finally {
      setConfirming(false)
    }
  }

  if (!confirming) {
    return <ActionButton label="Remove" variant="danger" size="sm" onClick={() => setConfirming(true)} />
  }
  return (
    <span class="flex items-center flex-wrap" style={{ gap: '8px' }}>
      <span class="o-pg-p">Deletes the profile and its harness config. Projects stay.</span>
      <ActionButton label="Remove account" variant="destructive" size="sm" onClick={remove} />
      <ActionButton label="Cancel" variant="secondary" size="sm" onClick={() => setConfirming(false)} />
    </span>
  )
}

export const Accounts: FunctionComponent<AccountsProps> = ({ projects, onOpenSession, onAccountsChanged }) => {
  const [deviceLogin, setDeviceLogin] = useState<{ account: string; harness: string } | null>(null)
  const [adding, setAdding] = useState(false)

  useEffect(() => { loadHarnesses() }, [])
  useEffect(() => watchUsage(), [])

  const response = harnesses.value
  const remote = !LOCAL_HOSTS.has(window.location.hostname)
  const doctor = response?.available ? response.doctor : null

  const cancelDeviceLogin = () => {
    if (!deviceLogin) return
    fetch(`/api/cw/accounts/${encodeURIComponent(deviceLogin.account)}/login/${encodeURIComponent(deviceLogin.harness)}`, { method: 'DELETE' })
      .catch(() => {})
    setDeviceLogin(null)
  }

  const connect = async (account: string, harness: string) => {
    if (supportsIn(response, harness, 'headless_login')) {
      setDeviceLogin({ account, harness })
      return
    }
    try {
      const res = await fetch('/api/cw/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'login', account, harness }),
      })
      const result = await res.json() as { ok: boolean; error?: string; session?: CWSession }
      if (result.ok && result.session) onOpenSession(result.session)
      else showToast(result.error ?? 'Could not open the login', 'error')
    } catch {
      showToast('Could not open the login', 'error')
    }
  }

  const needsConnecting = doctor
    ? doctor.accounts.reduce((n, a) => n + a.harnesses.filter(c => c.status === 'not_logged_in').length, 0)
    : 0
  const subtitle = doctor
    ? `${doctor.accounts.length} account${doctor.accounts.length === 1 ? '' : 's'} · ${doctor.harnesses.length} harnesses${needsConnecting ? ` · ${needsConnecting} to connect` : ''}`
    : 'Reading cw doctor'

  const projectCount = (account: string) => Object.values(projects).filter(p => p.account === account).length

  const renderAccount = (account: CWDoctorAccount) => {
    if (!doctor) return null
    const n = projectCount(account.name)
    const defaultCell = findCell(doctor, account.name, account.default_harness)
    const defaultLabel = [getHarnessStyle(account.default_harness).label, defaultCell && defaultCell.provider !== 'native' ? defaultCell.provider : null].filter(Boolean).join(' · ')
    return (
      <section key={account.name} class="o-pg-set" aria-label={account.name}>
        <div class="flex items-center flex-wrap" style={{ gap: '10px', paddingBottom: '14px' }}>
          <div class="o-pg-t">
            <h2 class="o-pg-h" style={{ fontSize: '17px' }}>{account.name}</h2>
            <small>Starts on {defaultLabel} · {n} project{n === 1 ? '' : 's'}</small>
          </div>
          {!remote && <ActionButton label="Start instructions" variant="secondary" size="sm" onClick={() => { dialog.value = { type: 'instructions', kind: 'account', name: account.name } }} />}
          <RemoveAccount account={account.name} onRemoved={() => { loadHarnesses(true); onAccountsChanged() }} />
        </div>
        {doctor.harnesses.map((h) => {
          const cell = findCell(doctor, account.name, h.name)
          const connecting = deviceLogin?.account === account.name && deviceLogin.harness === h.name
          const style = getHarnessStyle(h.name)
          const view = cell ? cellView(cell, connecting) : null
          return (
            <div key={h.name} class="o-pg-acc">
              <span class="inline-flex items-center" style={{ gap: '8px', fontWeight: 500 }}>
                <span class="o-pg-dot" style={{ color: style.color }} aria-hidden="true" />
                {style.label}
              </span>
              <span class="o-pg-p o-pg-line2">
                {cell && view ? cellDetailLine(view, h.version, supportsIn(response, h.name, 'headless_login'), cell) : 'Not configured for this account'}
              </span>
              <span class="o-pg-state">{view && <AccountCell view={view} onConnect={() => { void connect(account.name, h.name) }} onCancel={cancelDeviceLogin} />}</span>
              {cell && <AccountLimits account={account.name} harness={h.name} />}
              {connecting && (
                <div class="o-pg-login">
                  <DeviceLoginPanel
                    key={`${account.name}::${h.name}`}
                    account={account.name}
                    harness={h.name}
                    canUseApiKey={supportsIn(response, h.name, 'api_key_login')}
                    onConnected={() => setDeviceLogin(null)}
                    onClose={() => setDeviceLogin(null)}
                  />
                </div>
              )}
            </div>
          )
        })}
      </section>
    )
  }

  return (
    <>
      <PageHeader title="Accounts" subtitle={subtitle}>
        <ActionButton label="Refresh" variant="secondary" onClick={() => { void loadHarnesses(true) }} />
        <ActionButton label="Add account" variant="primary" onClick={() => setAdding(true)} />
      </PageHeader>

      <div class="o-pg-col">
        {adding && (
          <AddAccountForm
            response={response}
            onCancel={() => setAdding(false)}
            onCreated={() => { setAdding(false); loadHarnesses(true); onAccountsChanged() }}
          />
        )}

        {response && !response.available && (
          <section class="o-pg-set">
            <p class="o-pg-h">Harness status is unavailable: {response.reason}</p>
            <p class="o-pg-p" style={{ margin: '4px 0 14px' }}>The account view needs CW 0.3.0 or newer. You can still add an account by name.</p>
            <ActionButton label="Retry" variant="secondary" size="sm" onClick={() => { void loadHarnesses(true) }} />
          </section>
        )}

        {doctor && remote && (
          <Notice tone="orange">
            Orky is not opened on localhost. Browser logins redirect to localhost on the machine running the harness, so only device-code logins work from here.
          </Notice>
        )}

        {doctor && doctor.issues.map(f => <Notice key={f.code} tone="red">{f.message}</Notice>)}
        {doctor && doctor.warnings.map(f => <Notice key={f.code} tone="orange">{f.message}</Notice>)}

        {doctor?.accounts.map(renderAccount)}
      </div>
    </>
  )
}
