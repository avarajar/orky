import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { HARNESS_NAME_RE, MODEL_NAME_RE } from './cw-types.js'

// Named harness and model pairs, and the one each session type starts on unless picked otherwise
export const START_TYPES = ['task', 'review', 'loop', 'general'] as const
export type StartType = typeof START_TYPES[number]
export interface AgentProfile { id: string; name: string; harness: string; model?: string }
export interface AgentConfig { profiles: AgentProfile[]; defaults: Partial<Record<StartType, string>> }

export const MAX_PROFILES = 32
const ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/
const EMPTY: AgentConfig = { profiles: [], defaults: {} }

// a loop is Claude Code's /loop
export const profileFits = (type: StartType, harness: string): boolean => type !== 'loop' || harness === 'claude'

const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v)

function checkProfile(value: unknown): AgentProfile | null {
  if (!isRecord(value)) return null
  const { id, name, harness, model } = value
  if (typeof id !== 'string' || !ID_RE.test(id)) return null
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 40) return null
  if (typeof harness !== 'string' || !HARNESS_NAME_RE.test(harness)) return null
  if (model !== undefined && model !== '' && (typeof model !== 'string' || !MODEL_NAME_RE.test(model))) return null
  return { id, name: name.trim(), harness, ...(typeof model === 'string' && model ? { model } : {}) }
}

// unique profiles; a default naming no profile, or a loop's off Claude Code, is dropped; null for anything else
export function checkAgentConfig(value: unknown): AgentConfig | null {
  if (!isRecord(value) || !Array.isArray(value.profiles) || value.profiles.length > MAX_PROFILES) return null
  const profiles: AgentProfile[] = []
  for (const raw of value.profiles) {
    const profile = checkProfile(raw)
    if (!profile || profiles.some(p => p.id === profile.id)) return null
    profiles.push(profile)
  }
  const defaults: AgentConfig['defaults'] = {}
  for (const [type, id] of Object.entries(isRecord(value.defaults) ? value.defaults : {})) {
    if (!(START_TYPES as readonly string[]).includes(type)) return null
    const profile = profiles.find(p => p.id === id)
    if (profile && profileFits(type as StartType, profile.harness)) defaults[type as StartType] = profile.id
  }
  return { profiles, defaults }
}

export function readAgentConfig(file: string): AgentConfig {
  try {
    return checkAgentConfig(JSON.parse(readFileSync(file, 'utf-8'))) ?? EMPTY
  } catch {
    return EMPTY
  }
}

export function writeAgentConfig(file: string, config: AgentConfig): void {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(config, null, 2))
}
