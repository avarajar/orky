import { showToast } from '@forge-dev/ui'
import type { CWSession } from '@forge-dev/core'
import { findCell, type QuickType } from './types.js'
import { modelApplies, pickHarness, pickModel } from './models.js'
import { loadAgents, agentConfig } from '../hooks/useModels.js'
import { harnesses, missingTicketToken } from '../hooks/useHarnesses.js'
import { harnessUnavailableReason } from '../components/HarnessPicker.js'
import { announceSessionEnv, type StartedEnv } from '../hooks/useInfra.js'
import { disabledMcpsFor } from './mcps.js'

export type ProjectMap = Record<string, { path: string; account: string; harness?: string }>

// description: the job as said, kept in TASK_NOTES.md (the phone's spoken start)
export interface QuickStart { type: QuickType; project: string; account: string; value: string; projects: ProjectMap; harness?: string; model?: string; description?: string }
export type QuickStartOutcome = { kind: 'started'; session?: CWSession } | { kind: 'drawer' } | { kind: 'failed' }

// the harness a quick start runs on: the pick, else the type's saved default, the project's or the account's; Claude Code for a loop
export function quickHarness(q: Pick<QuickStart, 'type' | 'project' | 'account' | 'projects' | 'harness'>): string {
  const doctor = harnesses.value?.available ? harnesses.value.doctor : null
  return pickHarness(q.type, q.project || undefined, q.account, q.projects, doctor, agentConfig.value, q.harness)
}

// the model it runs: the pick (empty for the account's), else the type's saved default on that harness
export const quickModel = (q: Pick<QuickStart, 'type' | 'model'>, harness: string): string =>
  q.model ?? pickModel(q.type, harness, agentConfig.value)

// the start card's start, shared with module views; anything that needs a choice or a warning goes through New task
export async function quickStart(q: QuickStart): Promise<QuickStartOutcome> {
  await loadAgents()
  const response = harnesses.value
  const doctor = response?.available ? response.doctor : null
  const isGeneral = q.type === 'general'
  const harness = quickHarness(q)
  const cell = doctor ? findCell(doctor, q.account, harness) : undefined
  const blocked = doctor ? harnessUnavailableReason(harness, cell, q.type === 'loop') : null
  const missingToken = !isGeneral && missingTicketToken(response, harness, q.value)
  if (q.type === 'loop' || blocked || missingToken || cell?.status === 'not_logged_in') return { kind: 'drawer' }
  try {
    // a quick start loads only the default MCPs, like New task does before any are clicked on
    const disabledMcps = harness === 'claude' ? await disabledMcpsFor(q.project || undefined, q.account, 'defaults') : []
    const mcps = disabledMcps.length ? { disabledMcps } : {}
    const model = modelApplies(q.type, harness) ? quickModel(q, harness) : ''
    const extra = { ...(model ? { model } : {}), ...mcps }
    const body = isGeneral
      ? { type: q.type, account: q.account, project: q.project || undefined, harness: doctor ? harness : undefined, ...extra }
      : { type: q.type, project: q.project, task: q.value, account: q.account || undefined, harness: doctor ? harness : undefined, ...(q.description ? { description: q.description } : {}), ...extra }
    const res = await fetch('/api/cw/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const result = await res.json() as { ok: boolean; error?: string; session?: CWSession; env?: StartedEnv }
    if (!result.ok) {
      showToast(result.error ?? 'Failed to start', 'error')
      return { kind: 'failed' }
    }
    showToast(isGeneral ? 'Session started' : q.type === 'review' ? 'Review started' : 'Task started', 'success')
    announceSessionEnv(result.env, showToast)
    return { kind: 'started', session: result.session }
  } catch {
    showToast('Failed to start', 'error')
    return { kind: 'failed' }
  }
}
