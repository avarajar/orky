import { spawn as nodeSpawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ModuleError } from '@forge-dev/sdk'
import type { AgentRunInput, AgentRunResult, AgentToolResult } from '@forge-dev/sdk'
import { ACCOUNT_NAME_RE } from './cw-types.js'
import { envForAgent } from './cw-doctor.js'

const DEFAULT_TIMEOUT_MS = 180_000

// headless runs wait for claude.ai connectors to connect instead of starting without them
const CONNECTOR_ENV = { MCP_CONNECTION_NONBLOCKING: 'false', MCP_TIMEOUT: '60000' }

const MAX_TOOL_RESULT = 4 * 1024 * 1024

// Claude Code keeps a run's transcript, and the tool results too large to show the model, in <config>/projects/<cwd with every other character as ->
const projectDirs = (configDir: string, cwd: string) =>
  [...new Set([cwd, realpathSync(cwd)])].map(p => join(configDir, 'projects', p.replace(/[^a-zA-Z0-9]/g, '-')))

// "Output has been saved to <file>." or "Full output saved to: <file>"
const SAVED_TO = /saved to:? (\/\S+?\.(?:txt|json))\b/

const within = (file: string, roots: string[]) => roots.some(root => file.startsWith(root + '/'))

// a tool result as the model got it, or the file Claude Code saved it to when it was too large; only a file of this run's own
function resultText(content: unknown, roots: string[]): string | null {
  const text = typeof content === 'string' ? content
    : Array.isArray(content) ? content.map(c => (c && typeof c === 'object' && typeof (c as { text?: unknown }).text === 'string' ? (c as { text: string }).text : '')).join('')
      : null
  if (text === null) return null
  const saved = SAVED_TO.exec(text)?.[1]
  if (!saved) return text.slice(0, MAX_TOOL_RESULT)
  try {
    const file = realpathSync(saved)
    if (!within(file, roots.map(r => (existsSync(r) ? realpathSync(r) : r))) || statSync(file).size > MAX_TOOL_RESULT) return null
    return readFileSync(file, 'utf8')
  } catch {
    return null
  }
}

interface Final { result?: unknown; total_cost_usd?: unknown; num_turns?: unknown }

// stream-json: one event per line; tool calls come in assistant events, their results in user events, the answer in the result event
function readStream(stdout: string, keep: Set<string>, roots: string[]): { final: Final | null; toolResults: AgentToolResult[] } {
  const calls = new Map<string, { name: string; input: Record<string, unknown> }>()
  const toolResults: AgentToolResult[] = []
  let final: Final | null = null
  for (const line of stdout.split('\n')) {
    let e: { type?: string; message?: { content?: unknown }; result?: unknown }
    try {
      e = JSON.parse(line) as typeof e
    } catch {
      continue
    }
    const blocks = Array.isArray(e.message?.content) ? e.message.content as Array<Record<string, unknown>> : []
    if (e.type === 'assistant') {
      for (const b of blocks) {
        if (b.type !== 'tool_use' || typeof b.id !== 'string' || typeof b.name !== 'string') continue
        const input = b.input && typeof b.input === 'object' && !Array.isArray(b.input) ? b.input as Record<string, unknown> : {}
        calls.set(b.id, { name: b.name, input })
      }
    } else if (e.type === 'user') {
      for (const b of blocks) {
        const call = b.type === 'tool_result' && typeof b.tool_use_id === 'string' ? calls.get(b.tool_use_id) : undefined
        if (!call || !keep.has(call.name) || (b.is_error === true && !SAVED_TO.test(JSON.stringify(b.content)))) continue
        const text = resultText(b.content, roots)
        if (text !== null) toolResults.push({ tool: call.name, input: call.input, text })
      }
    } else if (e.type === 'result') {
      final = e as Final
    }
  }
  return { final, toolResults }
}

// runs one headless `claude -p` under a CW account's config folder; isolated: no MCP servers, settings or hooks, for text written by strangers
export function runAgent(input: AgentRunInput, o: { cwHome: string; spawn?: typeof nodeSpawn; isolated?: boolean }): Promise<AgentRunResult> {
  if (!ACCOUNT_NAME_RE.test(input.account)) return Promise.reject(new ModuleError('bad_request', 'Invalid account'))
  const configDir = join(o.cwHome, 'accounts', input.account)
  if (!existsSync(configDir)) return Promise.reject(new ModuleError('not_found', `Unknown account ${input.account}`))

  const bad = input.allowedTools.find(tool => !tool.startsWith('mcp__'))
  if (bad !== undefined) return Promise.reject(new ModuleError('bad_request', `allowedTools only takes MCP tools, not ${bad}`))
  const keep = new Set(input.keepToolResults ?? [])
  const stray = [...keep].find(tool => !input.allowedTools.includes(tool))
  if (stray !== undefined) return Promise.reject(new ModuleError('bad_request', `keepToolResults only takes allowed tools, not ${stray}`))

  const args = ['-p']
  if (input.model) args.push('--model', input.model)
  // no built-in tools at all: the allowlist only pre-approves, it does not take the others away
  args.push('--tools', '')
  if (o.isolated) args.push('--strict-mcp-config', '--setting-sources', '')
  args.push('--allowedTools', input.allowedTools.join(','), '--output-format', ...(keep.size ? ['stream-json', '--verbose'] : ['json']))
  const spawn = o.spawn ?? nodeSpawn
  const timeoutMs = input.timeoutMs ?? DEFAULT_TIMEOUT_MS

  // an empty folder of its own, so no project files or settings are within reach
  const cwd = mkdtempSync(join(tmpdir(), 'forge-agent-'))
  const roots = projectDirs(configDir, cwd)
  // the folder, and what Claude Code kept of the run under the account
  const cleanup = () => {
    for (const dir of [cwd, ...roots]) rmSync(dir, { recursive: true, force: true })
  }

  return new Promise<AgentRunResult>((resolve, reject) => {
    const child = spawn('claude', args, { cwd, env: { ...envForAgent(), CLAUDE_CONFIG_DIR: configDir, ...CONNECTOR_ENV }, stdio: ['pipe', 'pipe', 'pipe'] })
    // the prompt goes over stdin so one that starts with a dash is never read as a flag
    child.stdin?.on('error', () => {})
    child.stdin?.end(input.prompt)
    let stdout = ''
    let stderr = ''
    let settled = false
    const settle = (fn: () => void) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      fn()
    }
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      settle(() => reject(new ModuleError('unreachable', `the agent did not finish in ${Math.round(timeoutMs / 1000)} s`)))
    }, timeoutMs)

    child.stdout?.on('data', (d: Buffer) => { stdout += d.toString() })
    child.stderr?.on('data', (d: Buffer) => { stderr += d.toString() })
    child.on('error', (err: Error) => settle(() => reject(new ModuleError('unreachable', `could not run claude: ${err.message}`))))
    child.on('close', (code: number | null) => settle(() => {
      let parsed: Final
      let toolResults: AgentToolResult[] | undefined
      if (keep.size) {
        const read = readStream(stdout, keep, roots)
        if (!read.final) return reject(new ModuleError('upstream', `claude did not print a result (exit ${code}): ${stderr.trim().slice(0, 200)}`))
        parsed = read.final
        toolResults = read.toolResults
      } else {
        try {
          parsed = JSON.parse(stdout) as Final
        } catch {
          return reject(new ModuleError('upstream', `claude did not print JSON (exit ${code}): ${stderr.trim().slice(0, 200)}`))
        }
      }
      if (typeof parsed.result !== 'string') return reject(new ModuleError('upstream', `claude answered without a result (exit ${code})`))
      resolve({
        text: parsed.result,
        costUsd: typeof parsed.total_cost_usd === 'number' ? parsed.total_cost_usd : undefined,
        turns: typeof parsed.num_turns === 'number' ? parsed.num_turns : undefined,
        ...(toolResults ? { toolResults } : {}),
      })
    }))
  }).finally(cleanup)
}
