import { signal } from '@preact/signals'
import { requestJson } from './api.js'

// where a claude.ai connector signs in again
export const CONNECTORS_URL = 'https://claude.ai/settings/connectors'

export interface ToolsMcp { name: string; type: string; source: string; url?: string }
export interface ToolsPlugin { name: string; enabled: boolean; hasMcp: boolean; mcpName?: string; mcpType?: string; marketplace: string }
export interface ToolsConnector { name: string; status: 'connected' | 'needs_auth'; tools: number }
export interface ToolsClaudeAi {
  state: 'ok' | 'not_connected' | 'expired' | 'missing_scope' | 'disabled' | 'error'
  detail: string | null
  connectors: ToolsConnector[]
}
export interface ToolsInfo { account: string | null; mcps: ToolsMcp[]; plugins: ToolsPlugin[]; claudeAi?: ToolsClaudeAi }

export const toolsUrl = (project: string, account: string): string => {
  const q = new URLSearchParams()
  if (project) q.set('project', project)
  if (account) q.set('account', account)
  return `/api/cw/tools?${q.toString()}`
}

// Claude Code names a server's tools mcp__<server>__<tool>, with any other character as _, a plugin's server
// plugin_<plugin>_<server> and a claude.ai connector claude_ai_<name>; the prefix alone matches all of them in --disallowedTools
const toolName = (name: string): string => name.replace(/[^A-Za-z0-9_-]/g, '_')
export const mcpPrefix = (server: string, plugin?: string): string =>
  plugin ? `mcp__plugin_${toolName(plugin)}_${toolName(server)}` : `mcp__${toolName(server)}`
export const connectorPrefix = (name: string): string => `mcp__claude_ai_${toolName(name)}`

export interface LoadedMcp { name: string; title: string; prefix: string; claudeAi?: boolean }

const connectorTitle = (c: ToolsConnector): string =>
  c.status === 'needs_auth' ? 'claude.ai connector, sign in again in claude.ai' : `claude.ai connector, ${c.tools} tool${c.tools === 1 ? '' : 's'}`

// MCP servers Claude Code will load: the configured ones, those of enabled plugins and the account's claude.ai connectors
export function loadedMcps(tools: ToolsInfo): LoadedMcp[] {
  const own = tools.mcps.map(m => ({ name: m.name, title: `${m.type} · ${m.source}`, prefix: mcpPrefix(m.name) }))
  const fromPlugins = tools.plugins
    .filter(p => p.enabled && p.hasMcp && p.mcpName)
    .map(p => ({ name: p.mcpName ?? p.name, title: `plugin ${p.name}`, prefix: mcpPrefix(p.mcpName ?? p.name, p.name) }))
  const connectors = (tools.claudeAi?.connectors ?? [])
    .map(c => ({ name: c.name, title: connectorTitle(c), prefix: connectorPrefix(c.name), claudeAi: true }))
  return [...own, ...fromPlugins, ...connectors]
}

// why the claude.ai connectors are missing, when they are
export function connectorsNote(claudeAi: ToolsClaudeAi | undefined): string | null {
  if (!claudeAi || claudeAi.state === 'ok') return null
  if (claudeAi.state === 'not_connected') return 'No claude.ai connectors: this account is not signed in to claude.ai.'
  if (claudeAi.state === 'disabled') return 'claude.ai connectors are off in this account’s settings.'
  return `claude.ai connectors could not be read: ${claudeAi.detail ?? claudeAi.state}`
}

// what each project and account loads, as last read; null when it could not be
const startTools = signal<Record<string, ToolsInfo | null>>({})
const toolsKey = (project: string, account: string) => `${account} ${project}`
export const startToolsOf = (project: string, account: string): ToolsInfo | null | undefined => startTools.value[toolsKey(project, account)]
export async function loadStartTools(project: string, account: string): Promise<void> {
  const [tools] = await Promise.all([requestJson<ToolsInfo>('GET', toolsUrl(project, account)).catch(() => null), loadMcpDefaults()])
  const key = toolsKey(project, account)
  // a failed reading keeps the last good one
  startTools.value = { ...startTools.value, [key]: tools ?? startTools.value[key] ?? null }
}

export type McpMode = 'defaults' | 'none' | 'all'

// the MCPs a new Claude Code session loads unless told otherwise; null loads them all, undefined is not read yet
export const mcpDefaults = signal<string[] | null | undefined>(undefined)

let inFlight: Promise<string[] | null> | null = null
export function loadMcpDefaults(): Promise<string[] | null> {
  if (mcpDefaults.value !== undefined) return Promise.resolve(mcpDefaults.value)
  inFlight ??= requestJson<{ names: string[] | null }>('GET', '/api/cw/mcp-defaults')
    .then(r => { mcpDefaults.value = r.names; return r.names })
    .catch(() => null)
    .finally(() => { inFlight = null })
  return inFlight
}

export async function saveMcpDefaults(names: string[] | null): Promise<void> {
  const r = await requestJson<{ names: string[] | null }>('PUT', '/api/cw/mcp-defaults', { names })
  mcpDefaults.value = r.names
}

// "GitHub", "github" and a plugin's "plugin:github:github" all say github
const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

export const isDefaultMcp = (m: Pick<LoadedMcp, 'name'>, names: string[]): boolean => {
  const name = key(m.name)
  return names.some(n => { const k = key(n); return !!k && (name === k || name.includes(k)) })
}

// what --disallowedTools gets: nothing for all, every MCP for none, everything outside the list for defaults
export function disabledFor(mcps: LoadedMcp[], mode: McpMode, names: string[] | null | undefined): string[] {
  if (mode === 'all') return []
  if (mode === 'none') return mcps.map(m => m.prefix)
  if (!names) return []
  return mcps.filter(m => !isDefaultMcp(m, names)).map(m => m.prefix)
}

// the server takes up to 64 prefixes
export const MAX_DISABLED = 64

// for a start whose MCPs were not picked: read what would load and turn the rest off
export async function disabledMcpsFor(project: string | undefined, account: string, mode: McpMode): Promise<string[]> {
  if (mode === 'all') return []
  const [names, tools] = await Promise.all([
    loadMcpDefaults(),
    requestJson<ToolsInfo>('GET', toolsUrl(project ?? '', account)).catch(() => null),
  ])
  if (!tools) return []
  return [...new Set(disabledFor(loadedMcps(tools), mode, names))].slice(0, MAX_DISABLED)
}

// one session's MCP switches: what it starts without, and what its live terminal was launched with
export interface SessionMcps { disabledMcps: string[]; launched: string[] | null }

export const toggleMcp = (disabled: string[], prefix: string): string[] =>
  disabled.includes(prefix) ? disabled.filter(p => p !== prefix) : [...disabled, prefix]

export function mcpChipState(prefix: string, disabled: string[], launched: string[] | null): { on: boolean; pending: 'on' | 'off' | null } {
  const on = !disabled.includes(prefix)
  const changed = launched !== null && launched.includes(prefix) === on
  return { on, pending: changed ? (on ? 'on' : 'off') : null }
}

export function needsRestart(disabled: string[], launched: string[] | null): boolean {
  if (launched === null) return false
  const saved = new Set(disabled)
  return saved.size !== new Set(launched).size || launched.some(p => !saved.has(p))
}

export const sessionMcpsUrl = (project: string, sessionDir: string): string =>
  `/api/cw/session/${encodeURIComponent(project)}/${encodeURIComponent(sessionDir)}/mcps`
