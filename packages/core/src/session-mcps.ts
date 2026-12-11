import { sessionFolder, type CWReader } from './cw-reader.js'
import { checkDisabledMcps, pendingSessions, recentLaunch, saveSessionMcps } from './cw-start.js'
import { MAX_DISABLED_MCPS, type CWSession } from './cw-types.js'
import type { GeneralSessions } from './general-sessions.js'

export interface SessionMcpsDeps {
  reader: CWReader
  general?: GeneralSessions
  // the list a session's live terminal was launched with, null without one
  liveMcps?: (key: string) => string[] | null
}

export type SessionMcpsResult =
  | { ok: true; disabledMcps: string[]; launched: string[] | null }
  | { ok: false; status: 400 | 404; error: string }

const findSession = (project: string, sessionDir: string, key: string, deps: SessionMcpsDeps): CWSession | null =>
  pendingSessions.get(key) ?? deps.reader.getSession(project, sessionDir) ?? deps.general?.get(key) ?? recentLaunch(key) ?? null

const answer = (key: string, disabledMcps: string[] | undefined, deps: SessionMcpsDeps): SessionMcpsResult =>
  ({ ok: true, disabledMcps: disabledMcps ?? [], launched: deps.liveMcps?.(key) ?? null })

export function readSessionMcps(project: string, sessionDir: string, deps: SessionMcpsDeps): SessionMcpsResult {
  const key = `${project}::${sessionDir}`
  const session = findSession(project, sessionDir, key, deps)
  if (!session) return { ok: false, status: 404, error: 'Session not found' }
  return answer(key, session.disabledMcps, deps)
}

// saves the MCPs a Claude Code session starts without; the next launch reads them
export function writeSessionMcps(project: string, sessionDir: string, value: unknown, deps: SessionMcpsDeps): SessionMcpsResult {
  const checked = Array.isArray(value) ? checkDisabledMcps(value) : null
  if (!checked) return { ok: false, status: 400, error: `disabledMcps takes up to ${MAX_DISABLED_MCPS} MCP tool prefixes like mcp__linear` }
  const key = `${project}::${sessionDir}`
  const session = findSession(project, sessionDir, key, deps)
  if (!session) return { ok: false, status: 404, error: 'Session not found' }
  if ((session.harness ?? 'claude') !== 'claude') return { ok: false, status: 400, error: 'Only Claude Code sessions can turn MCPs on and off' }
  const pending = pendingSessions.get(key)
  if (pending) pending.disabledMcps = checked.length > 0 ? checked : undefined
  if (session.type === 'general') {
    deps.general?.setDisabledMcps(key, checked)
  } else {
    const dir = sessionFolder(deps.reader.cwHome, project, sessionDir)
    if (!dir) return { ok: false, status: 404, error: 'Session not found' }
    saveSessionMcps(dir, checked)
  }
  return answer(key, checked, deps)
}
