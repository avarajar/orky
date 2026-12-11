import { signal } from '@preact/signals'
import { useEffect } from 'preact/hooks'
import type { AgentConfig, ModelList } from '@forge-dev/core'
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

// named harness and model profiles, and the one each session type starts on
export const agentConfig = signal<AgentConfig>({ profiles: [], defaults: {} })
let agentsLoaded: Promise<void> | null = null

export function loadAgents(): Promise<void> {
  agentsLoaded ??= requestJson<AgentConfig>('GET', '/api/cw/agents')
    .then((config) => { agentConfig.value = config })
    .catch(() => { agentsLoaded = null })
  return agentsLoaded
}

// throws with the server's reason when it refuses
export async function saveAgents(config: AgentConfig): Promise<void> {
  agentConfig.value = await requestJson<AgentConfig>('PUT', '/api/cw/agents', config)
}
