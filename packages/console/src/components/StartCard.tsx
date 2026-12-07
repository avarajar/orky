import { type FunctionComponent } from 'preact'
import { useRef, useState } from 'preact/hooks'
import { ActionButton, showToast } from '@forge-dev/ui'
import type { CWSession } from '@forge-dev/core'
import { QUICK_TYPES, findCell, getTypeStyle, quickLabel, sessionTypeOf, soft, getHarnessStyle, resolveHarness, type QuickType } from '../config/types.js'
import { effectiveType, inferTask, startSummary, type StartContext } from '../config/inference.js'
import { startInput, typeOverride, setStartInput, startProject, startAccount } from '../state/startTask.js'
import { harnesses, missingTicketToken } from '../hooks/useHarnesses.js'
import { harnessUnavailableReason } from './HarnessPicker.js'
import { Combobox, projectOptions } from './Combobox.js'
import { FIELD_MIC_PAD, FieldVoice } from './VoiceButton.js'
import { appendText } from '../config/voice.js'
import { announceSessionEnv, type StartedEnv } from '../hooks/useInfra.js'
import { disabledMcpsFor } from '../config/mcps.js'

export type ProjectMap = Record<string, { path: string; account: string; harness?: string }>

export const InferenceLine: FunctionComponent<{ ctx: StartContext; size?: 'md' | 'sm' }> = ({ ctx, size = 'md' }) => {
  const { text, ready } = startSummary(startInput.value, { ...ctx, harness: getHarnessStyle(ctx.harness).label })
  const detected = ready && (ctx.type === 'general' || inferTask(startInput.value) !== null)
  return (
    <p
      class="flex items-center min-w-0"
      aria-live="polite"
      style={{ gap: '7px', fontSize: size === 'md' ? '12.5px' : '12px', color: detected ? 'var(--ink-2)' : 'var(--ink-3)' }}
    >
      {detected && (
        <span class="grid place-items-center shrink-0" style={{ width: '16px', height: '16px', borderRadius: '50%', background: soft('--ink-2') }}>
          <span class="i-lucide-check" style={{ width: '10px', height: '10px' }} />
        </span>
      )}
      <span class="min-w-0" style={{ overflowWrap: 'anywhere' }}>{text}</span>
    </p>
  )
}

// the picked type fills with its hue; the others are tints with their icon
export const TypeSegmented: FunctionComponent<{ fill?: boolean }> = ({ fill }) => {
  const active = effectiveType(startInput.value, typeOverride.value)
  return (
    <div role="group" aria-label="Task type" class={`type-chips ${fill ? 'flex' : 'inline-flex'} max-w-full`}>
      {QUICK_TYPES.map(t => {
        const on = active === t.key
        const label = quickLabel(t.key)
        const ts = getTypeStyle(t.sessionType)
        return (
          <button
            key={t.key}
            type="button"
            aria-pressed={on}
            title={label}
            class={`type-chip lift hop-host cursor-pointer${fill ? ' flex-1 justify-center' : ''}`}
            style={ts.vars}
            onClick={() => { typeOverride.value = t.key }}
          >
            <span class={`${ts.icon} hop`} aria-hidden="true" />
            <span class="type-chip-word">{label}</span>
          </button>
        )
      })}
    </div>
  )
}

interface StartCardProps {
  projects: ProjectMap
  accounts: string[]
  onStarted: (session?: CWSession) => void
  onOpenDrawer: () => void
}

const pickerStyle = { width: 'auto', maxWidth: '180px', height: '28px', padding: '0 26px 0 10px', borderRadius: 'var(--r-sm)', fontSize: '12.5px' }

const Picker: FunctionComponent<{ label: string; name?: string; value: string; onChange: (v: string) => void; options: Array<{ value: string; label: string }> }> = ({ label, name, value, onChange, options }) => (
  <label class="inline-flex items-center shrink-0" style={{ gap: '6px', fontSize: '12px', color: 'var(--ink-2)' }}>
    {label}
    <select class="field" aria-label={name ?? label} style={pickerStyle} value={value} onChange={(e) => onChange((e.target as HTMLSelectElement).value)}>
      {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  </label>
)

export const StartCard: FunctionComponent<StartCardProps> = ({ projects, accounts, onStarted, onOpenDrawer }) => {
  const [starting, setStarting] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const response = harnesses.value
  const doctor = response?.available ? response.doctor : null
  const type = effectiveType(startInput.value, typeOverride.value)
  const isGeneral = type === 'general'
  const project = startProject.value
  const projectNames = Object.keys(projects).sort()
  const account = isGeneral
    ? startAccount.value || projects[project]?.account || accounts[0] || ''
    : projects[project]?.account ?? ''
  const generalProjects = projectNames.filter(n => projects[n].account === account)
  const harness = type === 'loop' ? 'claude' : doctor ? resolveHarness(project || undefined, account, projects, doctor) : 'claude'
  const value = startInput.value.trim()
  const disabled = starting || (isGeneral ? !account : !value || !project)

  const start = async () => {
    if (disabled) return
    const cell = doctor ? findCell(doctor, account, harness) : undefined
    const blocked = doctor ? harnessUnavailableReason(harness, cell, type === 'loop') : null
    const missingToken = !isGeneral && missingTicketToken(response, harness, value)
    // anything that needs a choice or a warning goes through the drawer
    if (type === 'loop' || blocked || missingToken || cell?.status === 'not_logged_in') {
      onOpenDrawer()
      return
    }
    setStarting(true)
    try {
      // a quick start loads only the default MCPs, like New task does before any are clicked on
      const disabledMcps = harness === 'claude' ? await disabledMcpsFor(project || undefined, account, 'defaults') : []
      const mcps = disabledMcps.length ? { disabledMcps } : {}
      const body = isGeneral
        ? { type, account, project: project || undefined, harness: doctor ? harness : undefined, ...mcps }
        : { type, project, task: value, account: account || undefined, harness: doctor ? harness : undefined, ...mcps }
      const res = await fetch('/api/cw/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const result = await res.json() as { ok: boolean; error?: string; session?: CWSession; env?: StartedEnv }
      if (result.ok) {
        showToast(isGeneral ? 'Session started' : type === 'review' ? 'Review started' : 'Task started', 'success')
        if (!isGeneral) setStartInput('')
        announceSessionEnv(result.env, showToast)
        onStarted(result.session)
      } else {
        showToast(result.error ?? 'Failed to start', 'error')
      }
    } catch {
      showToast('Failed to start', 'error')
    } finally {
      setStarting(false)
    }
  }

  const changeAccount = (next: string) => {
    startAccount.value = next
    if (project && projects[project]?.account !== next) startProject.value = ''
  }

  const strong = { fontWeight: 500, color: 'var(--ink-2)' }
  return (
    // its own layer, so the project list opens over the list below
    <section class="start-card" style={{ position: 'relative', zIndex: 5, ...getTypeStyle(sessionTypeOf(type)).vars }} aria-label="Start a task">
      <div class="start-compose flex items-center" style={{ gap: '10px', minHeight: '48px', padding: '6px 6px 6px 16px', borderRadius: 'var(--r-md)' }}>
        <div class="relative min-w-0 flex-1">
          <input
            ref={inputRef}
            class="w-full"
            style={{ height: '36px', padding: `0 ${FIELD_MIC_PAD} 0 0`, border: 0, background: 'transparent', outline: 'none', color: 'var(--ink)', fontSize: '15px' }}
            placeholder={isGeneral ? 'A general session needs no name' : 'A ticket, a pull request, or what to do'}
            aria-label="Task name, ticket or pull request"
            value={startInput.value}
            onInput={(e) => setStartInput((e.target as HTMLInputElement).value)}
            onKeyDown={(e) => { if (e.key === 'Enter') void start() }}
          />
          {!isGeneral && (
            <FieldVoice
              target="the task"
              disabled={starting}
              onText={(text) => { setStartInput(appendText(startInput.value, text)); inputRef.current?.focus() }}
            />
          )}
        </div>
        <ActionButton label={isGeneral ? 'Launch' : 'Start'} loading={starting} disabled={disabled} onClick={start} />
      </div>
      <div class="flex items-center flex-wrap" style={{ gap: '8px 16px', marginTop: '12px' }}>
        <TypeSegmented />
        <div class="inline-flex items-center flex-wrap shrink-0" style={{ gap: '6px', fontSize: '12px', color: 'var(--ink-3)' }}>
          <span aria-hidden="true">in</span>
          <Combobox
            label="Project"
            value={project}
            onChange={(v) => { startProject.value = v }}
            placeholder={isGeneral ? 'No project' : 'Choose…'}
            options={isGeneral
              ? [{ value: '', label: 'No project' }, ...projectOptions(projects, accounts, generalProjects)]
              : projectOptions(projects, accounts, projectNames)}
          />
          {isGeneral
            ? <Picker label="as" name="Account" value={account} onChange={changeAccount} options={accounts.map(a => ({ value: a, label: a }))} />
            : account && <span>as <b style={strong}>{account}</b></span>}
          <span aria-hidden="true">·</span>
          <b style={strong}>{getHarnessStyle(harness).label}</b>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            class="cursor-pointer hover:text-ink"
            style={{ padding: 0, border: 0, background: 'transparent', fontSize: '12px', color: 'var(--ink-2)', textDecoration: 'underline', textDecorationColor: 'var(--hair-2)', textUnderlineOffset: '2px' }}
            onClick={onOpenDrawer}
          >
            change
          </button>
        </div>
      </div>
      <div style={{ marginTop: '10px', padding: '0 2px' }}>
        <InferenceLine ctx={{ type, project, account, harness }} size="sm" />
      </div>
    </section>
  )
}
