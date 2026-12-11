import type { AgentConfig, AgentProfile, CWDoctor, ModelList, StartType } from '@forge-dev/core'
import type { ComboOption } from '../components/Combobox.js'
import { findCell, getHarnessStyle, resolveHarness, type QuickType } from './types.js'

export const startTypeOf = (type: QuickType): StartType => type === 'dev' ? 'task' : type

// a harness a session can start on now: the account has it installed and signed in
export const harnessReady = (doctor: CWDoctor, account: string, harness: string): boolean => {
  const status = findCell(doctor, account, harness)?.status
  return status !== undefined && status !== 'not_installed' && status !== 'not_logged_in'
}

// cw launch passes a model to Claude Code only
export const modelApplies = (type: QuickType, harness: string): boolean => type !== 'general' || harness === 'claude'

export const defaultProfile = (type: QuickType, config: AgentConfig): AgentProfile | undefined => {
  const id = config.defaults[startTypeOf(type)]
  return id ? config.profiles.find(p => p.id === id) : undefined
}

// mirrors profileFits in @forge-dev/core: a loop is Claude Code's /loop
export const profileFits = (type: QuickType | StartType, harness: string): boolean => type !== 'loop' || harness === 'claude'

// the profiles a session of this type can start on for the account
export const readyProfiles = (type: QuickType, account: string, doctor: CWDoctor | null, config: AgentConfig): AgentProfile[] =>
  !doctor ? [] : config.profiles.filter(p => profileFits(type, p.harness) && harnessReady(doctor, account, p.harness))

// the harness a new session starts on: the pick, else the type's default profile, else the project's or account's
export function pickHarness(
  type: QuickType,
  project: string | undefined,
  account: string,
  projects: Record<string, { harness?: string }>,
  doctor: CWDoctor | null,
  config: AgentConfig,
  picked?: string,
): string {
  if (type === 'loop' || !doctor) return 'claude'
  for (const choice of [picked, defaultProfile(type, config)?.harness]) {
    if (choice && harnessReady(doctor, account, choice)) return choice
  }
  return resolveHarness(project, account, projects, doctor)
}

// the default profile's model, only on its own harness
export function pickModel(type: QuickType, harness: string, config: AgentConfig): string {
  const profile = defaultProfile(type, config)
  if (!profile?.model || !modelApplies(type, harness)) return ''
  return profile.harness === harness ? profile.model : ''
}

// a profile's harness and model in a few words
export const profileSummary = (p: AgentProfile): string => `${getHarnessStyle(p.harness).label} · ${p.model || 'default model'}`

// a unique id that fits core's profile id rule, which slugOf does not promise
export function profileId(name: string, taken: string[]): string {
  const base = name.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'agent'
  let id = base
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`
  return id
}

// Default first, then the harness's list; the account's own model names Default
export function modelOptions(list: ModelList | null, accountModel: string | null): ComboOption[] {
  const defaultLabel = accountModel || list?.models.find(m => m.isDefault)?.label
  return [
    { value: '', label: defaultLabel ? `Default · ${defaultLabel}` : 'Default' },
    ...(list?.models ?? []).map(m => ({ value: m.id, label: m.label, group: m.group })),
  ]
}

// the ready harnesses that can review a task other than the one that wrote it, the review profile's first
export function reviewerHarnesses(doctor: CWDoctor | null, account: string, author: string, config: AgentConfig): string[] {
  if (!doctor) return []
  const ready = doctor.harnesses.map(h => h.name).filter(name => name !== author && harnessReady(doctor, account, name))
  const preferred = defaultProfile('review', config)?.harness
  return preferred && ready.includes(preferred) ? [preferred, ...ready.filter(n => n !== preferred)] : ready
}
