import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { CWDoctor, CWDoctorCell } from './cw-types.js'
import { MODEL_NAME_RE } from './cw-types.js'
import { envWithoutHarness } from './cw-doctor.js'
import { OAUTH_BETA, readCredentials, type ClaudeUsageDeps } from './usage-claude.js'
import { callCodexAppServer } from './usage-codex.js'
import { obj, type Json } from './usage-window.js'
import { createLimiter } from './task-review.js'

const execFileAsync = promisify(execFile)

export interface HarnessModel { id: string; label: string; description?: string; group?: string; isDefault?: boolean }
export interface ModelList { harness: string; source: 'live' | 'fallback'; models: HarnessModel[]; detail: string | null }

const TTL_MS = 10 * 60_000
const FAILED_TTL_MS = 60_000
const TIMEOUT_MS = 15_000
const MODELS_URL = 'https://api.anthropic.com/v1/models?limit=100'

// Claude Code's aliases follow the newest model of each family
export const CLAUDE_ALIASES: HarnessModel[] = [
  { id: 'opus', label: 'Opus', description: 'Latest Opus · complex reasoning', group: 'Latest' },
  { id: 'sonnet', label: 'Sonnet', description: 'Latest Sonnet · daily coding', group: 'Latest' },
  { id: 'haiku', label: 'Haiku', description: 'Latest Haiku · fast, simple tasks', group: 'Latest' },
  { id: 'fable', label: 'Fable', description: 'Latest Fable', group: 'Latest' },
]

export function mapClaudeModels(payload: Json): HarnessModel[] {
  const data = Array.isArray(payload.data) ? payload.data : []
  return data.flatMap((row): HarnessModel[] => {
    const m = obj(row)
    const id = typeof m?.id === 'string' ? m.id : null
    if (!id || !MODEL_NAME_RE.test(id)) return []
    return [{ id, label: typeof m?.display_name === 'string' ? m.display_name : id, group: 'Versions' }]
  })
}

export function mapCodexModels(payload: Json): HarnessModel[] {
  const data = Array.isArray(payload.data) ? payload.data : []
  return data.flatMap((row): HarnessModel[] => {
    const m = obj(row)
    const id = typeof m?.id === 'string' ? m.id : null
    if (!id || !MODEL_NAME_RE.test(id) || m?.hidden === true) return []
    return [{
      id,
      label: typeof m?.displayName === 'string' ? m.displayName : id,
      description: typeof m?.description === 'string' ? m.description : undefined,
      isDefault: m?.isDefault === true || undefined,
    }]
  })
}

// `opencode models` prints one provider/model per line
export function parseOpencodeModels(text: string): HarnessModel[] {
  const seen = new Set<string>()
  return text.split('\n').flatMap((line): HarnessModel[] => {
    const id = line.trim()
    if (!id.includes('/') || !MODEL_NAME_RE.test(id) || seen.has(id)) return []
    seen.add(id)
    return [{ id, label: id, group: id.split('/')[0] }]
  })
}

export interface ModelListDeps {
  fetchImpl?: typeof fetch
  readKeychain?: ClaudeUsageDeps['readKeychain']
  callAppServer?: (bin: string, codexHome: string) => Promise<Json>
  runCommand?: (bin: string, args: string[], env: Record<string, string>) => Promise<string>
  now?: () => number
}

const message = (err: unknown) => err instanceof Error ? err.message : String(err)

async function claudeModels(cell: CWDoctorCell, deps: ModelListDeps): Promise<HarnessModel[]> {
  const credentials = await readCredentials(cell.config_dir, deps)
  if (!credentials) throw new Error('Not signed in')
  if (credentials.expiresAt !== null && credentials.expiresAt <= (deps.now ?? Date.now)()) throw new Error('The stored token has expired')
  const response = await (deps.fetchImpl ?? fetch)(MODELS_URL, {
    headers: { authorization: `Bearer ${credentials.accessToken}`, 'anthropic-beta': OAUTH_BETA, 'anthropic-version': '2023-06-01' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!response.ok) throw new Error(`Claude answered ${response.status}`)
  return [...CLAUDE_ALIASES, ...mapClaudeModels(await response.json() as Json)]
}

const runCommand = async (bin: string, args: string[], env: Record<string, string>): Promise<string> => {
  const pending = execFileAsync(bin, args, { env, timeout: TIMEOUT_MS, encoding: 'utf-8', maxBuffer: 4 * 1024 * 1024 })
  // closed stdin, so a prompt ends instead of waiting for the timeout
  pending.child.stdin?.end()
  return String((await pending).stdout)
}

// how each harness lists the models an account can use; a harness without one gets free text only
async function liveModels(cell: CWDoctorCell, bin: string | null, deps: ModelListDeps): Promise<HarnessModel[]> {
  switch (cell.harness) {
    case 'claude': return claudeModels(cell, deps)
    case 'codex': {
      if (!bin) throw new Error('codex is not on PATH')
      const call = deps.callAppServer ?? ((b: string, home: string) => callCodexAppServer(b, home, TIMEOUT_MS, 'model/list'))
      return mapCodexModels(await call(bin, cell.config_dir))
    }
    case 'opencode': {
      if (!bin) throw new Error('opencode is not on PATH')
      const env = { ...envWithoutHarness(), [cell.config_env]: cell.config_dir }
      return parseOpencodeModels(await (deps.runCommand ?? runCommand)(bin, ['models'], env))
    }
    default: throw new Error(`${cell.harness} does not list its models`)
  }
}

export const fallbackModels = (harness: string): HarnessModel[] => harness === 'claude' ? CLAUDE_ALIASES : []

export function createModelLister(deps: ModelListDeps = {}) {
  const now = deps.now ?? Date.now
  const cache = new Map<string, { until: number; list: ModelList }>()
  const inFlight = new Map<string, Promise<ModelList>>()
  // codex and opencode readings each spawn a process
  const limit = createLimiter(2)

  return {
    async list(doctor: CWDoctor, account: string, harness: string, fresh = false): Promise<ModelList | null> {
      const cell = doctor.accounts.find(a => a.name === account)?.harnesses.find(h => h.harness === harness)
      if (!cell) return null
      const key = `${harness}::${cell.config_dir}`
      const hit = cache.get(key)
      if (hit && !fresh && now() < hit.until) return hit.list
      const running = inFlight.get(key)
      if (running) return running
      const bin = doctor.harnesses.find(h => h.name === harness)?.path ?? null
      const job = limit(() => liveModels(cell, bin, deps))
        .then((models): ModelList => ({ harness, source: 'live', models, detail: null }))
        // the last good list beats the fallback when a reading fails
        .catch((err): ModelList => hit?.list.source === 'live'
          ? { ...hit.list, detail: message(err) }
          : { harness, source: 'fallback', models: fallbackModels(harness), detail: message(err) })
        .then((list) => {
          cache.set(key, { until: now() + (list.detail ? FAILED_TTL_MS : TTL_MS), list })
          inFlight.delete(key)
          return list
        })
      inFlight.set(key, job)
      return job
    },
  }
}
