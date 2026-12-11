import type { CWDoctor, ModelList, StartDefaults, StartType } from '@forge-dev/core'
import type { ComboOption } from '../components/Combobox.js'
import { findCell, resolveHarness, type QuickType } from './types.js'

export const startTypeOf = (type: QuickType): StartType => type === 'dev' ? 'task' : type

// a harness a session can start on now: the account has it installed and signed in
export const harnessReady = (doctor: CWDoctor, account: string, harness: string): boolean => {
  const status = findCell(doctor, account, harness)?.status
  return status !== undefined && status !== 'not_installed' && status !== 'not_logged_in'
}

// cw launch passes a model to Claude Code only
export const modelApplies = (type: QuickType, harness: string): boolean => type !== 'general' || harness === 'claude'

// the harness a new session starts on: the pick, else the type's saved default, else the project's or account's
export function pickHarness(
  type: QuickType,
  project: string | undefined,
  account: string,
  projects: Record<string, { harness?: string }>,
  doctor: CWDoctor | null,
  defaults: StartDefaults,
  picked?: string,
): string {
  if (type === 'loop' || !doctor) return 'claude'
  for (const choice of [picked, defaults[startTypeOf(type)]?.harness]) {
    if (choice && harnessReady(doctor, account, choice)) return choice
  }
  return resolveHarness(project, account, projects, doctor)
}

// the type's saved model, only on the harness it was saved with
export function pickModel(type: QuickType, harness: string, defaults: StartDefaults): string {
  const saved = defaults[startTypeOf(type)]
  if (!saved?.model || !modelApplies(type, harness)) return ''
  return (saved.harness ?? 'claude') === harness ? saved.model : ''
}

// Default first, then the harness's list; the account's own model names Default
export function modelOptions(list: ModelList | null, accountModel: string | null): ComboOption[] {
  const defaultLabel = accountModel || list?.models.find(m => m.isDefault)?.label
  return [
    { value: '', label: defaultLabel ? `Default · ${defaultLabel}` : 'Default' },
    ...(list?.models ?? []).map(m => ({ value: m.id, label: m.label, group: m.group })),
  ]
}

// the ready harnesses that can review a task other than the one that wrote it, the review default first
export function reviewerHarnesses(doctor: CWDoctor | null, account: string, author: string, defaults: StartDefaults): string[] {
  if (!doctor) return []
  const ready = doctor.harnesses.map(h => h.name).filter(name => name !== author && harnessReady(doctor, account, name))
  const preferred = defaults.review?.harness
  return preferred && ready.includes(preferred) ? [preferred, ...ready.filter(n => n !== preferred)] : ready
}
