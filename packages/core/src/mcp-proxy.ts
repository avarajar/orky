import { randomUUID } from 'node:crypto'
import { createClaudeConnectorsClient, type ClaudeConnectors } from './claude-connectors.js'
import { readCredentials, type ClaudeUsageDeps } from './usage-claude.js'

// The claude.ai connectors answer over MCP on this proxy, the one Claude Code itself uses; undocumented.
const PROXY_URL = 'https://mcp-proxy.anthropic.com/v1/mcp/'
const PROTOCOL = '2025-06-18'
const TIMEOUT_MS = 15_000

export type ToolCallResult =
  | { ok: true; texts: string[] }
  | { ok: false; state: 'no_connector' | 'needs_auth' | 'not_connected' | 'expired' | 'error'; detail: string }

export interface ConnectorCallerDeps extends ClaudeUsageDeps {
  connectors?: { get(configDir: string): Promise<ClaudeConnectors> }
}

type Json = Record<string, unknown>
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)

// a streamable HTTP answer is either plain JSON or SSE whose data lines carry the JSON-RPC messages
export function parseRpcAnswer(body: string, id: number): Json | null {
  const messages: unknown[] = []
  const trimmed = body.trim()
  if (trimmed.startsWith('{')) {
    try { messages.push(JSON.parse(trimmed)) } catch { return null }
  } else {
    for (const line of body.split('\n')) {
      if (!line.startsWith('data:')) continue
      try { messages.push(JSON.parse(line.slice(5))) } catch { /* a partial line is not ours */ }
    }
  }
  return (messages.find(m => isObject(m) && m.id === id) as Json | undefined) ?? null
}

// the text parts of a tools/call result, or why the tool refused
export function toolTexts(message: Json): ToolCallResult {
  if (isObject(message.error)) return { ok: false, state: 'error', detail: String(message.error.message ?? 'the connector refused the call') }
  const result = message.result
  if (!isObject(result) || !Array.isArray(result.content)) return { ok: false, state: 'error', detail: 'the connector answered an unknown shape' }
  const texts = result.content.flatMap(c => (isObject(c) && typeof c.text === 'string' ? [c.text] : []))
  if (result.isError === true) return { ok: false, state: 'error', detail: texts.join(' ').slice(0, 300) || 'the tool failed' }
  return { ok: true, texts }
}

/** Calls one tool of an account's claude.ai connector without a model in between */
export function createConnectorCaller(deps: ConnectorCallerDeps = {}) {
  const connectors = deps.connectors ?? createClaudeConnectorsClient(deps)
  const call = deps.fetchImpl ?? fetch
  const now = deps.now ?? Date.now

  return async function callTool(configDir: string, connector: string, tool: string, args: Json): Promise<ToolCallResult> {
    const list = await connectors.get(configDir)
    if (list.state === 'not_connected') return { ok: false, state: 'not_connected', detail: 'This account is not signed in to Claude' }
    if (list.state === 'expired') return { ok: false, state: 'expired', detail: list.detail ?? 'The account\'s sign-in has expired' }
    if (list.state !== 'ok') return { ok: false, state: 'error', detail: list.detail ?? `Connectors are ${list.state}` }
    const found = list.connectors.find(c => c.name.toLowerCase() === connector.toLowerCase())
    if (!found?.id) return { ok: false, state: 'no_connector', detail: `This account has no ${connector} connector on claude.ai` }
    if (found.status === 'needs_auth') return { ok: false, state: 'needs_auth', detail: `Sign in to ${connector} again on claude.ai` }

    const credentials = await readCredentials(configDir, deps)
    if (!credentials) return { ok: false, state: 'not_connected', detail: 'This account is not signed in to Claude' }
    if (credentials.expiresAt !== null && credentials.expiresAt <= now()) return { ok: false, state: 'expired', detail: 'The stored token has expired; open a session of this account to refresh it' }

    const headers: Record<string, string> = {
      authorization: `Bearer ${credentials.accessToken}`,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'x-mcp-client-session-id': randomUUID(),
    }
    const url = PROXY_URL + encodeURIComponent(found.id)
    const post = (body: Json) => call(url, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS) })
    try {
      const init = await post({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'orky', version: '1' } } })
      if (init.status === 401 || init.status === 403) return { ok: false, state: 'expired', detail: 'Claude rejected the stored token' }
      if (!init.ok) return { ok: false, state: 'error', detail: `The connector proxy answered ${init.status}` }
      await init.text()
      const session = init.headers.get('mcp-session-id')
      if (session) headers['mcp-session-id'] = session
      await (await post({ jsonrpc: '2.0', method: 'notifications/initialized' })).text()
      const answer = await post({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: tool, arguments: args } })
      if (!answer.ok) return { ok: false, state: 'error', detail: `The connector proxy answered ${answer.status}` }
      const message = parseRpcAnswer(await answer.text(), 2)
      return message ? toolTexts(message) : { ok: false, state: 'error', detail: 'The connector gave no answer' }
    } catch (err) {
      return { ok: false, state: 'error', detail: err instanceof Error ? err.message : String(err) }
    }
  }
}

export type ConnectorCaller = ReturnType<typeof createConnectorCaller>
