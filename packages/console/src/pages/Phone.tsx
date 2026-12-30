import { type FunctionComponent } from 'preact'
import { useCallback, useEffect, useState } from 'preact/hooks'
import { ActionButton, ToggleSwitch, showToast } from '@forge-dev/ui'
import type { PhoneDevice, PhoneStatus } from '@forge-dev/core'
import { PageHeader } from '../components/PageHeader.js'
import { Command } from '../components/Command.js'
import { errorText, requestJson } from '../config/api.js'
import { TAILSCALE_DOWNLOAD, awakeLine, lastSeenText, phoneSteps, waitingHoursText, type PhoneStep } from '../config/phone-access.js'
import { useNow } from '../hooks/useNow.js'

interface PairCode { code: string; expiresAt: number; url: string | null; qrSvg: string | null }

const POLL_MS = 10_000

const StepMark: FunctionComponent<{ n: number; done: boolean }> = ({ n, done }) => (
  <span
    class="grid place-items-center shrink-0"
    style={{
      width: '22px', height: '22px', borderRadius: '50%', fontSize: '12px', fontWeight: 600,
      background: done ? 'color-mix(in oklab, var(--ok) 16%, transparent)' : 'var(--fill)', color: done ? 'var(--ok)' : 'var(--ink-2)',
    }}
  >
    {done ? <span class="i-lucide-check" style={{ width: '13px', height: '13px' }} aria-label="Done" /> : n}
  </span>
)

const Countdown: FunctionComponent<{ until: number }> = ({ until }) => {
  const now = useNow()
  const left = Math.max(0, Math.ceil((until - now) / 1000))
  if (left === 0) return <span style={{ color: 'var(--state-err)' }}>expired, make a new one</span>
  return <span>{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')} left</span>
}

const PairPanel: FunctionComponent<{ pair: PairCode }> = ({ pair }) => (
  <div class="flex flex-wrap items-center" style={{ gap: '20px', padding: '6px 0 8px 34px' }}>
    {pair.qrSvg && (
      // the SVG is drawn by Orky's own server (qrcode) from the pairing URL
      <div
        aria-label="Pairing QR code"
        role="img"
        style={{ width: '168px', height: '168px', padding: '8px', borderRadius: 'var(--r-md)', background: '#fff' }}
        dangerouslySetInnerHTML={{ __html: pair.qrSvg }}
      />
    )}
    <div class="flex flex-col" style={{ gap: '6px' }}>
      <span class="o-pg-p">Scan it with the phone's camera, or type the code in the installed Orky app:</span>
      <span class="o-pg-pair">{pair.code}</span>
      <span class="o-pg-p">Single use · <Countdown until={pair.expiresAt} /></span>
      {pair.url && <code class="o-pg-sm" style={{ overflowWrap: 'anywhere' }}>{pair.url.replace(/code=\d+/, 'code=······')}</code>}
    </div>
  </div>
)

const DeviceRow: FunctionComponent<{ device: PhoneDevice; now: number; onChanged: () => void }> = ({ device, now, onChanged }) => {
  const [name, setName] = useState(device.name)
  useEffect(() => setName(device.name), [device.name])

  const rename = async () => {
    const next = name.trim()
    if (!next || next === device.name) { setName(device.name); return }
    try {
      await requestJson('PUT', `/api/phone/devices/${encodeURIComponent(device.id)}`, { name: next })
      onChanged()
    } catch (err) {
      showToast(`Could not rename: ${errorText(err)}`, 'error')
      setName(device.name)
    }
  }

  const revoke = async () => {
    try {
      await requestJson('DELETE', `/api/phone/devices/${encodeURIComponent(device.id)}`)
      showToast(`${device.name} can no longer reach Orky`, 'info')
      onChanged()
    } catch (err) {
      showToast(`Could not revoke: ${errorText(err)}`, 'error')
    }
  }

  return (
    <li class="o-pg-row">
      <span class="i-lucide-smartphone shrink-0" style={{ width: '16px', height: '16px', color: 'var(--ink-3)' }} />
      <input
        class="field"
        aria-label="Device name"
        value={name}
        maxLength={64}
        style={{ flex: '1 1 160px', minWidth: 0 }}
        onInput={(e) => setName((e.target as HTMLInputElement).value)}
        onBlur={() => void rename()}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
      />
      <span class="o-pg-sm" style={{ whiteSpace: 'nowrap' }}>seen {lastSeenText(device.lastSeen, now)}</span>
      <ActionButton label="Revoke" variant="danger" size="sm" onClick={revoke} />
    </li>
  )
}

// one choice among a few, as pressed buttons; used by keep-awake's mode and hours
function Choice<T extends string | number | null>({ label, options, value, disabled, onPick }: {
  label: string; options: Array<{ value: T; text: string; hint?: string }>; value: T; disabled?: boolean; onPick: (v: T) => void
}) {
  return (
    <div role="group" aria-label={label} class="flex flex-wrap" style={{ gap: '8px', padding: '4px 0' }}>
      {options.map(o => {
        const on = o.value === value
        return (
          <button key={String(o.value)} type="button" aria-pressed={on} title={o.hint} disabled={disabled} onClick={() => { if (!on) onPick(o.value) }}
            class="ui-btn ui-btn-sm"
            style={on ? { background: 'color-mix(in oklab, var(--accent) 18%, transparent)', color: 'var(--accent)' } : { color: 'var(--ink-2)' }}>
            {on && <span class="i-lucide-check" aria-hidden="true" style={{ width: '13px', height: '13px' }} />}
            {o.text}
          </button>
        )
      })}
    </div>
  )
}

const AWAKE_MODES: Array<{ value: 'sessions' | 'always'; text: string; hint: string }> = [
  { value: 'sessions', text: 'While sessions need it', hint: 'While a session works, 20 minutes after, and while one waits on you' },
  { value: 'always', text: 'Always on power', hint: 'Whenever it is plugged in, so the phone can start or resume anything' },
]
const HOURS: Array<2 | 4 | 8 | 12 | null> = [2, 4, 8, 12, null]

// Phone access: turn it on, set up HTTPS, pair phones, keep the Mac awake while sessions run
export const Phone: FunctionComponent = () => {
  const [status, setStatus] = useState<PhoneStatus | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [pair, setPair] = useState<PairCode | null>(null)
  const now = useNow()

  const load = useCallback(async () => {
    try {
      setStatus(await requestJson<PhoneStatus>('GET', '/api/phone/status'))
      setLoadError(null)
    } catch (err) {
      setLoadError(errorText(err))
    }
  }, [])

  useEffect(() => {
    void load()
    const timer = setInterval(() => { if (!document.hidden) void load() }, POLL_MS)
    return () => clearInterval(timer)
  }, [load])

  const act = async (what: string, method: string, url: string, body?: unknown) => {
    setBusy(what)
    try {
      const next = await requestJson<PhoneStatus>(method, url, body)
      setStatus(next)
      if (next.error) showToast(next.error, 'error')
      return next
    } catch (err) {
      showToast(errorText(err), 'error')
      return null
    } finally {
      setBusy(null)
    }
  }

  const setEnabled = async (on: boolean) => {
    const next = await act('enabled', 'PUT', '/api/phone/enabled', { on })
    if (!on || !next?.listening) setPair(null)
  }

  const makeCode = async () => {
    setBusy('pair')
    try {
      setPair(await requestJson<PairCode>('POST', '/api/phone/pair-code'))
    } catch (err) {
      showToast(errorText(err), 'error')
    } finally {
      setBusy(null)
    }
  }

  // a pairing code that was used shows up as a new device: the panel is done
  const deviceCount = status?.devices.length ?? 0
  const [seenDevices, setSeenDevices] = useState(deviceCount)
  useEffect(() => {
    if (deviceCount > seenDevices && pair) { setPair(null); showToast('Phone paired', 'success') }
    setSeenDevices(deviceCount)
  }, [deviceCount])

  if (!status) {
    return (
      <>
        <PageHeader title="Phone" subtitle="Attend sessions from your phone over Tailscale" />
        <div class="o-pg-col">
          {loadError
            ? <p class="o-pg-note o-pg-red">Could not read phone access: {loadError}</p>
            : <p class="o-pg-p">Reading phone access</p>}
        </div>
      </>
    )
  }

  const steps = phoneSteps(status)
  const allDone = steps.every(s => s.done)
  const headline = allDone
    ? `Your phone reaches Orky at ${status.phoneUrl}`
    : status.listening
      ? 'Phone access is on. Finish the steps below to use it from your phone.'
      : 'Phone access is off. Nothing outside this Mac can reach Orky.'

  const stepAction = (step: PhoneStep) => {
    switch (step.id) {
      case 'tailscale':
        return !step.done && <a href={TAILSCALE_DOWNLOAD} target="_blank" rel="noreferrer" class="o-pg-link">Get Tailscale ↗</a>
      case 'listener':
        return <ToggleSwitch checked={status.enabled} disabled={busy === 'enabled'} label="Phone access" onChange={(on) => void setEnabled(on)} />
      case 'serve':
        return !step.done && (
          <div class="flex items-center flex-wrap" style={{ gap: '8px' }}>
            {step.command && <Command text={step.command} />}
            <ActionButton label="Do it" size="sm" variant="secondary" disabled={!status.listening} loading={busy === 'serve'} onClick={() => act('serve', 'POST', '/api/phone/serve').then(() => {})} />
          </div>
        )
      case 'pair':
        return <ActionButton label={pair ? 'New code' : 'Pair a phone'} size="sm" variant={step.done ? 'secondary' : 'primary'} disabled={!status.listening} loading={busy === 'pair'} onClick={makeCode} />
    }
  }

  return (
    <>
      <PageHeader title="Phone" subtitle={headline} />

      <div class="o-pg-col">
        {status.error && <p role="alert" class="o-pg-note o-pg-red">{status.error}</p>}

        <section class="o-pg-set">
          <h2 class="o-pg-h">Set up</h2>
          <ol class="flex flex-col" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {steps.map((step, i) => (
              <li key={step.id} class={i ? 'o-pg-line' : ''}>
                <div class="o-pg-row">
                  <StepMark n={i + 1} done={step.done} />
                  <span class="o-pg-t" style={{ color: step.done ? 'var(--ink-2)' : undefined }}>{step.text}</span>
                  {stepAction(step)}
                </div>
                {step.id === 'pair' && pair && <PairPanel pair={pair} />}
              </li>
            ))}
          </ol>
        </section>

        <section class="o-pg-set flex flex-col" style={{ gap: '10px' }}>
          <div class="flex items-center" style={{ gap: '12px' }}>
            <div class="flex flex-col min-w-0" style={{ flex: 1 }}>
              <h2 class="o-pg-h">Keep the Mac awake</h2>
              <span class="o-pg-p">Only on power: a Mac that sleeps cannot be reached from the phone.</span>
            </div>
            <ToggleSwitch checked={status.keepAwake.enabled} disabled={busy === 'awake'} label="Keep the Mac awake" onChange={(on) => void act('awake', 'PUT', '/api/phone/keep-awake', { on })} />
          </div>
          {status.keepAwake.enabled && <>
            <Choice label="When to keep it awake" options={AWAKE_MODES} value={status.keepAwake.mode} disabled={busy === 'awake'}
              onPick={(mode) => void act('awake', 'PUT', '/api/phone/keep-awake', { mode })} />
            {status.keepAwake.mode === 'always' ? (
              <span class="o-pg-p">Stays awake whenever it is plugged in, with or without sessions, so you can start or resume anything from the phone.</span>
            ) : <>
              <span class="o-pg-p">While a session works and 20 minutes after. A session waiting on you keeps it awake for:</span>
              <Choice label="How long a waiting session keeps it awake" options={HOURS.map(h => ({ value: h, text: waitingHoursText(h) }))}
                value={status.keepAwake.waitingHours} disabled={busy === 'awake'}
                onPick={(waitingHours) => void act('awake', 'PUT', '/api/phone/keep-awake', { waitingHours })} />
            </>}
            <div class="flex items-center" style={{ gap: '12px', paddingTop: '12px', borderTop: '.5px solid var(--hair)' }}>
              <div class="flex flex-col min-w-0" style={{ flex: 1 }}>
                <span style={{ fontWeight: 500 }}>Also on battery while a session works</span>
                <span class="o-pg-p">Unplugged or in a power cut, a running session is not cut off halfway. Waiting sessions and Always on power still need the charger.</span>
              </div>
              <ToggleSwitch checked={status.keepAwake.batteryWhileWorking} disabled={busy === 'awake'} label="Also on battery while a session works"
                onChange={(on) => void act('awake', 'PUT', '/api/phone/keep-awake', { batteryWhileWorking: on })} />
            </div>
          </>}
          <span style={{ alignSelf: 'flex-start', fontSize: '13px', fontWeight: 500, padding: '3px 9px', borderRadius: '6px', background: status.keepAwake.holding ? 'color-mix(in oklab, var(--ok) 15%, transparent)' : 'var(--fill)', color: status.keepAwake.holding ? 'var(--ok)' : 'var(--ink-2)' }}>{awakeLine(status.keepAwake, now)}</span>
          <span class="o-pg-p">A closed lid still sleeps the Mac unless an external display is connected.</span>
        </section>

        <section class="o-pg-set">
          <h2 class="o-pg-h">Paired phones</h2>
          {status.devices.length === 0
            ? <p class="o-pg-p">None yet. Pairing a phone gives it its own key, which you can revoke here.</p>
            : (
              <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                {status.devices.map(d => <DeviceRow key={d.id} device={d} now={now} onChanged={() => void load()} />)}
              </ul>
            )}
        </section>

        <p class="o-pg-p" style={{ padding: '0 2px' }}>
          The phone reaches Orky only through your tailnet, and only what the phone layout needs. Turn on device approval in Tailscale's admin console and add an ACL that lets only your own devices reach this Mac's port; Orky cannot set these for you.
        </p>
      </div>
    </>
  )
}
