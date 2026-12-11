import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { HARNESS_NAME_RE, MODEL_NAME_RE } from './cw-types.js'

// The harness and model a new session of each type starts on unless picked otherwise
export const START_TYPES = ['task', 'review', 'loop', 'general'] as const
export type StartType = typeof START_TYPES[number]
export interface StartChoice { harness?: string; model?: string }
export type StartDefaults = Partial<Record<StartType, StartChoice>>

function checkChoice(value: unknown): StartChoice | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const { harness, model } = value as Record<string, unknown>
  // an empty string means no choice
  if (harness !== undefined && harness !== '' && (typeof harness !== 'string' || !HARNESS_NAME_RE.test(harness))) return null
  if (model !== undefined && model !== '' && (typeof model !== 'string' || !MODEL_NAME_RE.test(model))) return null
  const choice: StartChoice = {}
  if (typeof harness === 'string' && harness) choice.harness = harness
  if (typeof model === 'string' && model) choice.model = model
  return choice
}

// every known type with a valid choice; null for anything else
export function checkStartDefaults(value: unknown): StartDefaults | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const out: StartDefaults = {}
  for (const [type, raw] of Object.entries(value)) {
    if (!(START_TYPES as readonly string[]).includes(type)) return null
    const choice = checkChoice(raw)
    if (!choice) return null
    if (type === 'loop' && choice.harness && choice.harness !== 'claude') return null
    if (choice.harness || choice.model) out[type as StartType] = choice
  }
  return out
}

export function readStartDefaults(file: string): StartDefaults {
  if (!existsSync(file)) return {}
  try {
    return checkStartDefaults(JSON.parse(readFileSync(file, 'utf-8'))) ?? {}
  } catch {
    return {}
  }
}

export function writeStartDefaults(file: string, defaults: StartDefaults): void {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(defaults, null, 2))
}
