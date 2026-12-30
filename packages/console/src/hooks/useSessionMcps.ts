import { signal } from '@preact/signals'
import { requestJson } from '../config/api.js'
import { sessionMcpsUrl, toolsUrl, type SessionMcps, type ToolsInfo } from '../config/mcps.js'

// what Claude Code loads for a project under an account, by toolsKey; null when it could not be read
export const tools = signal<Record<string, ToolsInfo | null>>({})
// each session's MCP switches, by session key
export const sessionMcps = signal<Record<string, SessionMcps>>({})

export const toolsKey = (project: string, account: string): string => `${project} ${account}`

export async function loadTools(project: string, account: string, fresh = false): Promise<void> {
  const key = toolsKey(project, account)
  const info = await requestJson<ToolsInfo>('GET', `${toolsUrl(project, account)}${fresh ? '&fresh=1' : ''}`).catch(() => tools.value[key] ?? null)
  tools.value = { ...tools.value, [key]: info }
}

export async function loadSessionMcps(project: string, sessionDir: string): Promise<void> {
  const mcps = await requestJson<SessionMcps>('GET', sessionMcpsUrl(project, sessionDir)).catch(() => null)
  if (mcps) sessionMcps.value = { ...sessionMcps.value, [`${project}::${sessionDir}`]: mcps }
}

export async function saveSessionMcps(project: string, sessionDir: string, disabledMcps: string[]): Promise<void> {
  const mcps = await requestJson<SessionMcps>('PUT', sessionMcpsUrl(project, sessionDir), { disabledMcps })
  sessionMcps.value = { ...sessionMcps.value, [`${project}::${sessionDir}`]: mcps }
}
