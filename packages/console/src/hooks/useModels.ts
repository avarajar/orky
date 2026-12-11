import { signal } from '@preact/signals'
import { useEffect } from 'preact/hooks'
import type { ModelList, StartChoice, StartDefaults, StartType } from '@forge-dev/core'
import { requestJson } from '../config/api.js'

// each account and harness's model list, read once per page load unless refreshed
const modelLists = signal<Record<string, ModelList | null>>({})
const inFlight = new Map<string, Promise<void>>()

const keyOf = (account: string, harness: string) => `${account}::${harness}`

export function loadModels(account: string, harness: string, fresh = false): Promise<void> {
  const key = keyOf(account, harness)
  if (!account || !harness) return Promise.resolve()
  if (!fresh && key in modelLists.value) return Promise.resolve()
  const running = inFlight.get(key)
  if (running) return running
  const job = fetch(`/api/cw/models?account=${encodeURIComponent(account)}&harness=${encodeURIComponent(harness)}${fresh ? '&fresh=1' : ''}`)
    .then(r => r.ok ? r.json() as Promise<ModelList> : null)
    .catch(() => null)
    .then((list) => {
      modelLists.value = { ...modelLists.value, [key]: list }
      inFlight.delete(key)
    })
  inFlight.set(key, job)
  return job
}

export function useModels(account: string, harness: string): ModelList | null {
  useEffect(() => { void loadModels(account, harness) }, [account, harness])
  return modelLists.value[keyOf(account, harness)] ?? null
}

// the harness and model each session type starts on unless picked otherwise
export const startDefaults = signal<StartDefaults>({})
let defaultsLoaded: Promise<void> | null = null

export function loadStartDefaults(): Promise<void> {
  defaultsLoaded ??= requestJson<{ defaults: StartDefaults }>('GET', '/api/cw/start-defaults')
    .then((body) => { startDefaults.value = body.defaults })
    .catch(() => { defaultsLoaded = null })
  return defaultsLoaded
}

// throws with the server's reason when it refuses
export async function saveStartDefault(type: StartType, choice: StartChoice | null): Promise<void> {
  const next: StartDefaults = { ...startDefaults.value }
  if (choice && (choice.harness || choice.model)) next[type] = choice
  else delete next[type]
  startDefaults.value = (await requestJson<{ defaults: StartDefaults }>('PUT', '/api/cw/start-defaults', { defaults: next })).defaults
}
