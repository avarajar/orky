import { describe, expect, it } from 'vitest'
import { createConnectorCaller, parseRpcAnswer, toolTexts } from './mcp-proxy.js'
import type { ClaudeConnectors } from './claude-connectors.js'

const creds = JSON.stringify({ claudeAiOauth: { accessToken: 'tok', expiresAt: null, scopes: null } })
const linear: ClaudeConnectors = { state: 'ok', detail: null, connectors: [{ name: 'Linear', status: 'connected', tools: 3, id: 'mcpsrv_1' }] }
const sse = (message: object) => `event: message\ndata: ${JSON.stringify(message)}\n\n`

describe('parseRpcAnswer', () => {
  it('reads plain JSON and SSE data lines', () => {
    expect(parseRpcAnswer('{"jsonrpc":"2.0","id":2,"result":{}}', 2)).toEqual({ jsonrpc: '2.0', id: 2, result: {} })
    expect(parseRpcAnswer(sse({ id: 1 }) + sse({ id: 2, result: { a: 1 } }), 2)).toEqual({ id: 2, result: { a: 1 } })
    expect(parseRpcAnswer('data: {broken', 2)).toBeNull()
  })
})

describe('toolTexts', () => {
  it('keeps the text parts and reports tool errors', () => {
    expect(toolTexts({ result: { content: [{ type: 'text', text: 'a' }, { type: 'image' }] } })).toEqual({ ok: true, texts: ['a'] })
    expect(toolTexts({ result: { isError: true, content: [{ type: 'text', text: 'nope' }] } })).toEqual({ ok: false, state: 'error', detail: 'nope' })
    expect(toolTexts({ error: { message: 'bad' } })).toEqual({ ok: false, state: 'error', detail: 'bad' })
  })
})

describe('createConnectorCaller', () => {
  it('initializes, then calls the tool with the session headers', async () => {
    const calls: Array<{ url: string; headers: Record<string, string>; body: { method: string } }> = []
    const fetchImpl = (async (url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { method: string; id?: number }
      calls.push({ url, headers: init.headers as Record<string, string>, body })
      if (body.method === 'initialize') return new Response(sse({ id: 1, result: {} }), { headers: { 'mcp-session-id': 'sess' } })
      if (body.method === 'tools/call') return new Response(sse({ id: 2, result: { content: [{ type: 'text', text: '{"comments":[]}' }] } }))
      return new Response('', { status: 202 })
    }) as typeof fetch
    const callTool = createConnectorCaller({ fetchImpl, readKeychain: () => creds, connectors: { get: async () => linear } })
    expect(await callTool('/cfg', 'linear', 'list_comments', { issueId: 'ABC-1' })).toEqual({ ok: true, texts: ['{"comments":[]}'] })
    expect(calls.map(c => c.body.method)).toEqual(['initialize', 'notifications/initialized', 'tools/call'])
    expect(calls[0].url).toBe('https://mcp-proxy.anthropic.com/v1/mcp/mcpsrv_1')
    expect(calls[0].headers.authorization).toBe('Bearer tok')
    expect(calls[0].headers['x-mcp-client-session-id']).toMatch(/^[0-9a-f-]{36}$/)
    expect(calls[2].headers['mcp-session-id']).toBe('sess')
  })

  it('says why it cannot call before touching the network', async () => {
    const fetchImpl = (async () => { throw new Error('no network') }) as typeof fetch
    const none = createConnectorCaller({ fetchImpl, readKeychain: () => creds, connectors: { get: async () => ({ ...linear, connectors: [] }) } })
    expect(await none('/cfg', 'Linear', 'x', {})).toMatchObject({ ok: false, state: 'no_connector' })
    const auth = createConnectorCaller({ fetchImpl, readKeychain: () => creds, connectors: { get: async () => ({ ...linear, connectors: [{ ...linear.connectors[0], status: 'needs_auth' }] }) } })
    expect(await auth('/cfg', 'Linear', 'x', {})).toMatchObject({ ok: false, state: 'needs_auth' })
    const expired = createConnectorCaller({ fetchImpl, readKeychain: () => creds, connectors: { get: async () => ({ state: 'expired', detail: null, connectors: [] }) } })
    expect(await expired('/cfg', 'Linear', 'x', {})).toMatchObject({ ok: false, state: 'expired' })
  })

  it('turns a rejected token and a network failure into states', async () => {
    const rejected = createConnectorCaller({ fetchImpl: (async () => new Response('', { status: 401 })) as typeof fetch, readKeychain: () => creds, connectors: { get: async () => linear } })
    expect(await rejected('/cfg', 'Linear', 'x', {})).toMatchObject({ ok: false, state: 'expired' })
    const down = createConnectorCaller({ fetchImpl: (async () => { throw new Error('offline') }) as typeof fetch, readKeychain: () => creds, connectors: { get: async () => linear } })
    expect(await down('/cfg', 'Linear', 'x', {})).toEqual({ ok: false, state: 'error', detail: 'offline' })
  })
})
