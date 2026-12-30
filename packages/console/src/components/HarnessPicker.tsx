import { type FunctionComponent } from 'preact'
import type { AgentProfile, CWDoctorCell } from '@forge-dev/core'
import { defaultProfile, readyProfiles } from '../config/models.js'
import { findCell, getHarnessStyle, type QuickType } from '../config/types.js'
import { harnesses } from '../hooks/useHarnesses.js'
import { agentConfig } from '../hooks/useModels.js'

export const harnessUnavailableReason = (harness: string, cell: CWDoctorCell | undefined, isLoop: boolean): string | null => {
  if (isLoop && harness !== 'claude') return "Loop uses Claude Code's /loop"
  if (cell?.status === 'not_installed') return typeof cell.detail === 'string' && cell.detail ? cell.detail : 'Not installed'
  return null
}

const NOT_READY: Record<string, string> = { not_installed: 'not installed', not_logged_in: 'not signed in' }

interface HarnessPickerProps {
  kind: QuickType
  account: string
  // what the session would run on now
  harness: string
  model: string
  // the saved agent picked, and whether anything was picked by hand
  agent?: string
  picked: boolean
  onHarness: (harness: string) => void
  onAgent: (agent: AgentProfile) => void
}

// an agent you saved sets the model too; one that is not ready can be picked, and the composer says what it needs
export const HarnessPicker: FunctionComponent<HarnessPickerProps> = ({ kind, account, harness, model, agent, picked, onHarness, onAgent }) => {
  const doctor = harnesses.value?.available ? harnesses.value.doctor : null
  const config = agentConfig.value
  const saved = readyProfiles(kind, account, doctor, config)
  const fits = (p: AgentProfile | undefined) => p && p.harness === harness && (p.model ?? '') === model
  const current = picked ? saved.find(p => p.id === agent && fits(p)) : saved.find(p => p.id === defaultProfile(kind, config)?.id && fits(p))
  const names = doctor?.harnesses.map(h => h.name) ?? [harness]
  const pick = (value: string) => {
    const profile = saved.find(p => `p:${p.id}` === value)
    if (profile) onAgent(profile)
    else onHarness(value)
  }
  const version = doctor?.harnesses.find(h => h.name === harness)?.version
  return (
    <select class={`o-pick ${picked ? 'o-set' : ''}`} aria-label="Agent" title={version ? `Agent, ${getHarnessStyle(harness).label} ${version}` : 'Agent'} value={current ? `p:${current.id}` : harness} onChange={e => pick(e.currentTarget.value)}>
      <optgroup label="Agent">
        {names.map((name) => {
          const reason = kind === 'loop' && name !== 'claude' ? 'not for loops' : NOT_READY[doctor ? findCell(doctor, account, name)?.status ?? '' : '']
          return <option key={name} value={name}>{getHarnessStyle(name).label}{reason ? `, ${reason}` : ''}</option>
        })}
      </optgroup>
      {saved.length > 0 && (
        <optgroup label="Saved agents">
          {saved.map(p => <option key={p.id} value={`p:${p.id}`}>{p.name}</option>)}
        </optgroup>
      )}
    </select>
  )
}
