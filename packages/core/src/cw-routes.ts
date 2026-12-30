import { MAX_DEFAULT_MCPS, checkMcpDefaults, readMcpDefaults, writeMcpDefaults } from './mcp-defaults.js'
import { MAX_PROFILES, checkAgentConfig, readAgentConfig, writeAgentConfig } from './agent-profiles.js'
import { createModelLister, type ModelListDeps } from './harness-models.js'
import { Hono, type Context } from 'hono'
import { CWReader, sessionFolder } from './cw-reader.js'
import { ACCOUNT_NAME_RE, HARNESS_NAME_RE, PROVIDER_NAME_RE, MODEL_NAME_RE, type CWSession } from './cw-types.js'
import { execFileSync, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { readFileSync, writeFileSync, existsSync, rmSync, readdirSync, statSync } from 'node:fs'
import type { Dirent } from 'node:fs'
import { join, resolve, dirname, basename, isAbsolute } from 'node:path'
import { homedir } from 'node:os'
import { createDoctorClient, envWithoutHarness, readContextTokens } from './cw-doctor.js'
import type { EventEmitter } from './module-events.js'
import { createUsageClient, type UsageClientDeps } from './usage.js'
import type { SessionUpdates } from './session-updates.js'
import { createClaudeConnectorsClient, type ClaudeConnectorsDeps } from './claude-connectors.js'
import { HARNESS_CAPABILITIES, supports } from './harness-capabilities.js'
import { LoginManager } from './login-manager.js'
import { importApiKey } from './api-key-login.js'
import type { AutoApprove } from './auto-approve.js'
import { approvePullRequest } from './pull-request-approve.js'
import { isMergeMethod, mergePullRequest, readMergeOptions } from './pull-request-merge.js'
import { createLimiter, createReviewStates, resolveBase, runCommand, type ReviewStates, type Runner, type RunResult } from './task-review.js'
import { detectEditors, openInEditor, systemProbe, type DetectedEditor } from './editors.js'
import { tailOutput } from './output.js'
import type { GeneralSessions } from './general-sessions.js'
import { ProjectSettings, startBaseResolver } from './project-settings.js'
import { fetchOrigin, readRemoteBranches, readRepoDefault, resolveStartBase, searchBranches, type RemoteBranch } from './git-branches.js'
import { prepareStart, pendingSessions, recentLaunch, recentLaunches, type StartInput } from './cw-start.js'
import { readSessionMcps, writeSessionMcps, type SessionMcpsResult } from './session-mcps.js'

const execFileAsync = promisify(execFile)

export { pendingSessions }

// An absolute path, because Forge is often started where ~/.cw/bin is not on PATH
export function resolveCwBin(cwHome: string): string {
  const candidate = join(cwHome, 'bin', 'cw')
  return existsSync(candidate) ? candidate : 'cw'
}

const CW_DONE_TIMEOUT_MS = 60_000

export function cwDoneTimeoutMessage(ms: number): string {
  return `cw --done timed out after ${ms % 1000 === 0 ? `${ms / 1000} s` : `${ms} ms`}`
}

async function runCw(bin: string, args: string[], timeoutMs: number): Promise<RunResult & { timedOut: boolean }> {
  const pending = execFileAsync(bin, args, { env: envWithoutHarness(), timeout: timeoutMs, maxBuffer: 5 * 1024 * 1024 })
  // nobody answers a prompt here, so cw sees end of input instead of waiting for the timeout
  pending.child.stdin?.end()
  try {
    const { stdout, stderr } = await pending
    return { code: 0, stdout: String(stdout), stderr: String(stderr), timedOut: false }
  } catch (err) {
    const e = err as { code?: number | string | null; killed?: boolean; signal?: string | null; stdout?: string; stderr?: string; message: string }
    // a maxBuffer overflow also kills the child, but reports a string code
    if (e.killed && e.signal === 'SIGTERM' && typeof e.code !== 'string') {
      return { code: 124, stdout: e.stdout ?? '', stderr: e.stderr ?? '', timedOut: true }
    }
    return { code: typeof e.code === 'number' ? e.code : 1, stdout: e.stdout ?? '', stderr: e.stderr || e.message, timedOut: false }
  }
}

// a session's own database and Redis index (session-envs.ts), made on start and dropped on done
export interface SessionEnvHooks {
  provision: (project: string, sessionDir: string) => Promise<{ db: string | null; redisIndex: number | null; vars: Record<string, string> } | null>
  teardown: (project: string, sessionDir: string) => Promise<unknown>
}

export function cwRoutes(reader: CWReader, options: { loginManager?: LoginManager; localOnly?: boolean; runner?: Runner; editors?: DetectedEditor[]; cwDoneTimeoutMs?: number; usage?: UsageClientDeps; connectors?: ClaudeConnectorsDeps; events?: EventEmitter; general?: GeneralSessions; killSession?: (key: string) => void; liveMcps?: (key: string) => string[] | null; mcpDefaultsFile?: string; agentsFile?: string; models?: ModelListDeps; sessionEnv?: SessionEnvHooks; projectSettingsFile?: string; updates?: SessionUpdates; reviewStates?: ReviewStates; autoApprove?: AutoApprove; onSessionDone?: (key: string) => void; onProjectRemoved?: (project: string) => void } = {}): Hono {
  const app = new Hono()
  const cwBin = resolveCwBin(reader.cwHome)
  const logins = options.loginManager ?? new LoginManager(cwBin)
  const run = options.runner ?? runCommand
  const localOnly = options.localOnly ?? true
  const editors = options.editors ?? detectEditors(systemProbe)
  const cwDoneTimeoutMs = options.cwDoneTimeoutMs ?? CW_DONE_TIMEOUT_MS
  const limitGh = createLimiter(4)
  const reviewStates = options.reviewStates ?? createReviewStates({ run, limitGh, exists: existsSync })
  const knownAccount = (name: string) => ACCOUNT_NAME_RE.test(name) && reader.getAccounts().includes(name)

  const doctor = createDoctorClient(cwBin)

  // the branch a project's tasks start from (`cw work --base`), and the branches to suggest while typing one
  const projectSettings = options.projectSettingsFile ? new ProjectSettings(options.projectSettingsFile) : null
  const startBase = projectSettings ? startBaseResolver(reader, projectSettings, run) : undefined
  const BRANCHES_TTL_MS = 60_000
  const branchCache = new Map<string, { at: number; value: Promise<RemoteBranch[]> }>()
  const branchesOf = (path: string, fresh: boolean) => {
    const hit = branchCache.get(path)
    if (hit && !fresh && Date.now() - hit.at < BRANCHES_TTL_MS) return hit.value
    const value = readRemoteBranches(run, path)
    branchCache.set(path, { at: Date.now(), value })
    return value
  }
  const projectPath = (project: string) => reader.getProjects()[project]?.path ?? null

  // the last status of each account and harness, to tell modules what changed
  let cells: Map<string, string> | null = null
  const noteHarnesses = (accounts: Array<{ name: string; harnesses: Array<{ harness: string; status: string }> }>) => {
    const next = new Map<string, string>()
    for (const a of accounts) for (const h of a.harnesses) next.set(`${a.name}\u0000${h.harness}`, h.status)
    if (cells && options.events) {
      for (const [key, to] of next) {
        const from = cells.get(key)
        if (from === undefined || from === to) continue
        const [account, harness] = key.split('\u0000')
        options.events.emit('harness.changed', { account, harness, from, to })
      }
    }
    cells = next
  }

  app.get('/harnesses', async (c) => {
    const result = await doctor.get(c.req.query('fresh') === '1')
    if (!result.available) return c.json(result)
    noteHarnesses(result.doctor.accounts)
    const capabilities = Object.fromEntries(
      result.doctor.harnesses.map(h => [h.name, [...(HARNESS_CAPABILITIES[h.name] ?? [])]])
    )
    return c.json({ ...result, capabilities, contextTokens: readContextTokens(reader.cwHome) })
  })

  const usage = createUsageClient(options.usage)
  const connectors = createClaudeConnectorsClient(options.connectors)

  app.get('/usage', async (c) => {
    const result = await doctor.get()
    if (!result.available) return c.json(result)
    return c.json({ available: true, usage: await usage.get(result.doctor, c.req.query('fresh') === '1') })
  })

  const models = createModelLister(options.models)

  // the models an account can pick on a harness, read from the harness itself
  app.get('/models', async (c) => {
    const account = c.req.query('account') ?? ''
    const harness = c.req.query('harness') ?? ''
    if (!ACCOUNT_NAME_RE.test(account) || !HARNESS_NAME_RE.test(harness)) return c.json({ error: 'account and harness are required' }, 400)
    const result = await doctor.get()
    if (!result.available) return c.json({ error: result.reason }, 503)
    const list = await models.list(result.doctor, account, harness, c.req.query('fresh') === '1')
    return list ? c.json(list) : c.json({ error: 'Unknown account or harness' }, 404)
  })

  app.get('/projects', (c) => {
    return c.json(reader.getProjects())
  })

  app.get('/spaces', (c) => {
    const project = c.req.query('project')
    const spaces = [...reader.getSpaces(project), ...(options.general?.list(project) ?? [])]
    // a session the phone or a module launched headless is live before CW writes its session.json
    const listed = new Set(spaces.map(s => `${s.project}::${s.sessionDir}`))
    for (const s of recentLaunches()) {
      if ((project === undefined || s.project === project) && !listed.has(`${s.project}::${s.sessionDir}`)) spaces.push(s)
    }
    return c.json(spaces.sort((a, b) => new Date(b.last_opened).getTime() - new Date(a.last_opened).getTime()))
  })

  app.get('/session/:project/:sessionDir', (c) => {
    const { project, sessionDir } = c.req.param()
    // a session started headless (a module's cw.start) is known before CW writes its session.json
    const key = `${project}::${sessionDir}`
    const session = reader.getSession(project, sessionDir) ?? options.general?.get(key) ?? recentLaunch(key)
    if (!session) return c.json({ error: 'Session not found' }, 404)
    return c.json(session)
  })

  // the MCPs one session starts without; a live terminal keeps its own until it restarts
  const mcpsDeps = { reader, general: options.general, liveMcps: options.liveMcps }
  const mcpsReply = (c: Context, result: SessionMcpsResult) => result.ok
    ? c.json({ disabledMcps: result.disabledMcps, launched: result.launched })
    : c.json({ error: result.error }, result.status)
  app.get('/session/:project/:sessionDir/mcps', (c) => {
    const { project, sessionDir } = c.req.param()
    return mcpsReply(c, readSessionMcps(project, sessionDir, mcpsDeps))
  })
  app.put('/session/:project/:sessionDir/mcps', async (c) => {
    const { project, sessionDir } = c.req.param()
    const body = await c.req.json<{ disabledMcps?: unknown }>().catch(() => ({} as { disabledMcps?: unknown }))
    return mcpsReply(c, writeSessionMcps(project, sessionDir, body.disabledMcps, mcpsDeps))
  })

  app.get('/notes/:project/:sessionDir', (c) => {
    const { project, sessionDir } = c.req.param()
    const content = reader.getNotes(project, sessionDir)
    return c.json({ content })
  })

  app.get('/accounts', (c) => {
    return c.json(reader.getAccounts())
  })

  app.post('/accounts', async (c) => {
    const body = await c.req.json<{ name: string; harness?: string; provider?: string; model?: string }>()
    const harness = body.harness || undefined
    const provider = body.provider || undefined
    const model = body.model || undefined

    if (!body.name || !body.name.trim()) {
      return c.json({ ok: false, error: 'Account name is required' }, 400)
    }

    const trimmed = body.name.trim()
    if (!ACCOUNT_NAME_RE.test(trimmed)) {
      return c.json({ ok: false, error: 'Name must start with a letter or number and contain only letters, numbers, hyphens, and underscores (max 64 chars)' }, 400)
    }
    if (harness && !HARNESS_NAME_RE.test(harness)) {
      return c.json({ ok: false, error: 'Invalid harness' }, 400)
    }
    if (provider && !PROVIDER_NAME_RE.test(provider)) {
      return c.json({ ok: false, error: 'Invalid provider' }, 400)
    }
    if (provider && !supports(harness, 'custom_provider')) {
      return c.json({ ok: false, error: `${harness ?? 'claude'} cannot use a provider` }, 400)
    }
    if (model && !MODEL_NAME_RE.test(model)) {
      return c.json({ ok: false, error: 'Invalid model' }, 400)
    }

    if (reader.getAccounts().includes(trimmed)) {
      return c.json({ ok: false, error: `Account "${trimmed}" already exists` }, 409)
    }

    const args = ['account', 'add', trimmed]
    if (harness) args.push('--harness', harness)
    if (provider) args.push('--provider', provider)
    if (model) args.push('--model', model)

    try {
      await execFileAsync(cwBin, args, { encoding: 'utf-8', timeout: 10000, env: envWithoutHarness() })
      return c.json({ ok: true, name: trimmed })
    } catch (err) {
      const stderr = (err as { stderr?: string }).stderr?.trim().split('\n')[0]
      const message = stderr || (err instanceof Error ? err.message : 'Unknown error')
      return c.json({ ok: false, error: `Failed to create account: ${message}` }, 500)
    }
  })

  app.delete('/accounts/:name', async (c) => {
    const name = c.req.param('name')

    if (!ACCOUNT_NAME_RE.test(name)) {
      return c.json({ ok: false, error: 'Invalid account name' }, 400)
    }

    const accountDir = join(reader.cwHome, 'accounts', name)

    if (!existsSync(accountDir)) {
      return c.json({ ok: false, error: `Account "${name}" not found` }, 404)
    }

    try {
      const { rmSync } = await import('node:fs')
      rmSync(accountDir, { recursive: true, force: true })
      return c.json({ ok: true })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error'
      return c.json({ ok: false, error: `Failed to remove account: ${message}` }, 500)
    }
  })

  app.post('/accounts/:name/login', async (c) => {
    const name = c.req.param('name')
    const { harness } = await c.req.json<{ harness?: string }>()
    if (!knownAccount(name)) return c.json({ ok: false, error: 'Unknown account' }, 404)
    if (!harness || !HARNESS_NAME_RE.test(harness)) return c.json({ ok: false, error: 'Invalid harness' }, 400)
    if (!supports(harness, 'headless_login')) {
      return c.json({ ok: false, error: `${harness} has no headless login` }, 400)
    }
    return c.json({ ok: true, login: logins.start(name, harness) })
  })

  app.get('/accounts/:name/login/:harness', (c) => {
    const login = logins.get(c.req.param('name'), c.req.param('harness'))
    return login ? c.json({ ok: true, login }) : c.json({ ok: false, error: 'No login in progress' }, 404)
  })

  app.delete('/accounts/:name/login/:harness', (c) => {
    logins.stop(c.req.param('name'), c.req.param('harness'))
    return c.json({ ok: true })
  })

  app.post('/accounts/:name/api-key', async (c) => {
    const name = c.req.param('name')
    const { harness, apiKey } = await c.req.json<{ harness?: string; apiKey?: string }>()
    if (!knownAccount(name)) return c.json({ ok: false, error: 'Unknown account' }, 404)
    if (!harness || !HARNESS_NAME_RE.test(harness)) return c.json({ ok: false, error: 'Invalid harness' }, 400)
    if (!supports(harness, 'api_key_login')) {
      return c.json({ ok: false, error: `${harness} has no API key login` }, 400)
    }
    if (!apiKey || /[\r\n]/.test(apiKey) || apiKey.length < 8 || apiKey.length > 4096) {
      return c.json({ ok: false, error: 'Invalid API key' }, 400)
    }
    const result = await importApiKey(cwBin, name, harness, apiKey)
    return result.ok ? c.json({ ok: true }) : c.json({ ok: false, error: result.error }, 500)
  })

  app.get('/detect/:project', (c) => {
    const project = c.req.param('project')
    return c.json(reader.detectStack(project))
  })

  // ?account= picks whose config folder to read (defaults to the project's); an unknown one falls back
  app.get('/mcps', (c) => {
    return c.json(reader.getMCPs(c.req.query('project'), c.req.query('account')))
  })

  // plus the account's claude.ai connectors, read from claude.ai with its token (5 min cache, ?fresh=1)
  app.get('/tools', async (c) => {
    const tools = reader.getTools(c.req.query('project'), c.req.query('account'))
    const { configDir, connectorsOff } = reader.claudeConfig(tools.account)
    const claudeAi = await connectors.get(configDir, { disabled: connectorsOff, fresh: c.req.query('fresh') === '1' })
    return c.json({ ...tools, claudeAi })
  })

  // Shared lookup for the git info routes below. Sessions read from disk
  // (e.g. loop sessions, which CW may persist without a `worktree` field)
  // can have an empty/undefined worktree. Running git with `cwd: undefined`
  // would silently inherit the Forge server's own cwd and leak ITS repo's
  // git state into the UI, so callers must check `worktree` before shelling
  // out and return their own "empty" shape instead.
  const loadGitSession = (project: string, sessionDir: string): { session: CWSession } | { error: true } | { empty: true } => {
    const session = reader.getSession(project, sessionDir)
    if (!session) return { error: true }
    if (!session.worktree) return { empty: true }
    return { session }
  }

  app.get('/git/status/:project/:sessionDir', async (c) => {
    const result = loadGitSession(c.req.param('project'), c.req.param('sessionDir'))
    if ('error' in result) return c.json({ error: 'Session not found' }, 404)
    if ('empty' in result) return c.json({ output: '' })
    const status = await run('git', ['status', '--short'], result.session.worktree)
    return c.json({ output: status.code === 0 ? status.stdout : '' })
  })

  app.get('/git/log/:project/:sessionDir', async (c) => {
    const result = loadGitSession(c.req.param('project'), c.req.param('sessionDir'))
    if ('error' in result) return c.json({ error: 'Session not found' }, 404)
    if ('empty' in result) return c.json({ output: '' })
    const log = await run('git', ['log', '--oneline', '-20'], result.session.worktree)
    return c.json({ output: log.code === 0 ? log.stdout : '' })
  })

  app.get('/git/branch/:project/:sessionDir', async (c) => {
    const result = loadGitSession(c.req.param('project'), c.req.param('sessionDir'))
    if ('error' in result) return c.json({ error: 'Session not found' }, 404)
    if ('empty' in result) return c.json({ branch: '' })
    const head = await run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], result.session.worktree)
    return c.json({ branch: head.code === 0 ? head.stdout.trim() : '' })
  })

  app.get('/git/diff/:project/:sessionDir', async (c) => {
    const result = loadGitSession(c.req.param('project'), c.req.param('sessionDir'))
    if ('error' in result) return c.json({ error: 'Session not found' }, 404)
    if ('empty' in result) return c.json({ output: '' })
    const worktree = result.session.worktree
    // D3 without the pull request step, so this route never calls gh
    const base = await resolveBase(run, worktree, [result.session.base_branch, 'origin/HEAD', 'origin/main'])
    if (!base) return c.json({ output: '' })
    const diff = await run('git', ['diff', '--stat', base], worktree)
    return c.json({ output: diff.code === 0 ? diff.stdout : '' })
  })

  app.get('/review-state/:project/:sessionDir', async (c) => {
    const project = c.req.param('project')
    const sessionDir = c.req.param('sessionDir')
    const session = reader.getSession(project, sessionDir)
    if (!session) return c.json({ error: 'Session not found' }, 404)

    return c.json(await reviewStates.get(`${project}::${sessionDir}`, session, reader.getProjects()[project]?.path ?? null, c.req.query('fresh') === '1'))
  })

  // one of the session's own pull requests, read again or from the cache
  const sessionPullRequest = (project: string, sessionDir: string, number: string) => {
    const session = reader.getSession(project, sessionDir)
    if (!session) return null
    const path = projectPath(project)
    return {
      cwd: path ?? session.worktree ?? reader.cwHome,
      read: async (fresh: boolean) => (await reviewStates.get(`${project}::${sessionDir}`, session, path, fresh)).prs.find(p => String(p.number) === number) ?? null,
    }
  }

  const MERGE_ROUTE = '/pull-requests/:project/:sessionDir/:number/merge'
  app.get(MERGE_ROUTE, async (c) => {
    if (!localOnly) return c.json({ error: 'Merging only works on the machine running Orky' }, 403)
    const found = sessionPullRequest(c.req.param('project'), c.req.param('sessionDir'), c.req.param('number'))
    const pr = await found?.read(false)
    if (!found || !pr) return c.json({ error: 'Pull request not found in this session' }, 404)
    const options = await readMergeOptions(run, found.cwd, pr)
    return options.ok ? c.json({ methods: options.methods }) : c.json({ error: options.error }, 502)
  })

  app.post(MERGE_ROUTE, async (c) => {
    if (!localOnly) return c.json({ error: 'Merging only works on the machine running Orky' }, 403)
    const { method, head } = await c.req.json<{ method?: unknown; head?: unknown }>().catch(() => ({ method: undefined, head: undefined }))
    if (!isMergeMethod(method) || typeof head !== 'string' || !head) return c.json({ error: 'method and head are required' }, 400)
    const found = sessionPullRequest(c.req.param('project'), c.req.param('sessionDir'), c.req.param('number'))
    if (!found) return c.json({ error: 'Session not found' }, 404)
    const result = await mergePullRequest(run, found.cwd, { method, head }, () => found.read(true))
    return result.ok ? c.json({ merged: result.merged }) : c.json({ error: result.error }, result.status)
  })

  app.post('/pull-requests/:project/:sessionDir/:number/approve', async (c) => {
    if (!localOnly) return c.json({ error: 'Approving only works on the machine running Orky' }, 403)
    const { head } = await c.req.json<{ head?: unknown }>().catch(() => ({ head: undefined }))
    if (typeof head !== 'string' || !head) return c.json({ error: 'head is required' }, 400)
    const found = sessionPullRequest(c.req.param('project'), c.req.param('sessionDir'), c.req.param('number'))
    if (!found) return c.json({ error: 'Session not found' }, 404)
    const result = await approvePullRequest(run, found.cwd, head, () => found.read(true))
    return result.ok ? c.json({ approved: true }) : c.json({ error: result.error }, result.status)
  })

  const autoApprove = options.autoApprove
  if (autoApprove) {
    app.get('/auto-approve', (c) => c.json({ reviews: autoApprove.views() }))

    app.put('/auto-approve/:project/:sessionDir', async (c) => {
      const project = c.req.param('project')
      const sessionDir = c.req.param('sessionDir')
      const { on } = await c.req.json<{ on?: unknown }>().catch(() => ({ on: undefined }))
      if (typeof on !== 'boolean') return c.json({ error: 'on must be true or false' }, 400)
      const session = reader.getSession(project, sessionDir)
      if (!session) return c.json({ error: 'Session not found' }, 404)
      if (session.type !== 'review' || !/^\d+$/.test(session.pr ?? '')) return c.json({ error: 'Only a pull request review can be approved' }, 400)
      return c.json(autoApprove.set(`${project}::${sessionDir}`, on))
    })
  }

  const updates = options.updates
  if (updates) {
    app.get('/updates', (c) => c.json({ counts: updates.counts(), statuses: updates.statuses() }))

    app.get('/updates/:project/:sessionDir', async (c) => {
      const project = c.req.param('project')
      const sessionDir = c.req.param('sessionDir')
      if (!reader.getSession(project, sessionDir)) return c.json({ error: 'Session not found' }, 404)
      if (c.req.query('fresh') === '1') await updates.check(project, sessionDir)
      return c.json(updates.view(project, sessionDir))
    })

    app.post('/updates/:project/:sessionDir/seen', async (c) => {
      const body = await c.req.json<{ ids?: unknown; all?: unknown }>().catch(() => ({} as { ids?: unknown; all?: unknown }))
      const ids = body.all === true ? 'all' : Array.isArray(body.ids) && body.ids.every(i => typeof i === 'string') ? body.ids as string[] : null
      if (!ids) return c.json({ error: 'Send ids or all: true' }, 400)
      return c.json({ seen: updates.markSeen(c.req.param('project'), c.req.param('sessionDir'), ids) })
    })

    app.post('/updates/:project/:sessionDir/send', async (c) => {
      const body = await c.req.json<{ id?: unknown }>().catch(() => ({} as { id?: unknown }))
      if (typeof body.id !== 'string') return c.json({ error: 'Send the update id' }, 400)
      const outcome = updates.send(c.req.param('project'), c.req.param('sessionDir'), body.id)
      if (outcome === 'unknown') return c.json({ error: 'No such update' }, 404)
      if (outcome === 'no_terminal') return c.json({ error: 'the session has no live terminal' }, 409)
      return c.json({ ok: true })
    })
  }

  // the MCPs a new Claude Code session loads by default; { names: null } loads them all
  app.get('/mcp-defaults', (c) => c.json({ names: options.mcpDefaultsFile ? readMcpDefaults(options.mcpDefaultsFile) : null }))

  app.put('/mcp-defaults', async (c) => {
    if (!options.mcpDefaultsFile) return c.json({ error: 'MCP defaults are not kept here' }, 404)
    const body = await c.req.json<{ names?: unknown }>().catch(() => ({} as { names?: unknown }))
    const names = body.names === null ? null : checkMcpDefaults(body.names)
    if (body.names !== null && !names) return c.json({ error: `names takes up to ${MAX_DEFAULT_MCPS} MCP names, or null for all` }, 400)
    writeMcpDefaults(options.mcpDefaultsFile, names)
    return c.json({ names })
  })

  // named harness and model profiles, and the one each session type starts on
  app.get('/agents', (c) => c.json(options.agentsFile ? readAgentConfig(options.agentsFile) : { profiles: [], defaults: {} }))

  app.put('/agents', async (c) => {
    if (!options.agentsFile) return c.json({ error: 'Agent profiles are not kept here' }, 404)
    const config = checkAgentConfig(await c.req.json().catch(() => null))
    if (!config) return c.json({ error: `Up to ${MAX_PROFILES} profiles with a unique id, a name, a harness and an optional model; and defaults that name a profile` }, 400)
    writeAgentConfig(options.agentsFile, config)
    return c.json(config)
  })

  app.get('/editors', (c) => c.json({
    enabled: localOnly,
    editors: localOnly ? editors.map(({ id, label }) => ({ id, label })) : [],
  }))

  app.post('/open-in-editor', async (c) => {
    if (!localOnly) {
      return c.json({ ok: false, error: 'Opening an editor only works on the machine running Orky' }, 403)
    }
    const { project, sessionDir, editor } = await c.req.json<{ project: string; sessionDir: string; editor: string }>()
    const target = editors.find(e => e.id === editor)
    if (!target) return c.json({ ok: false, error: `Editor not available: ${editor}` }, 400)
    const session = reader.getSession(project, sessionDir)
    if (!session?.worktree || !existsSync(session.worktree)) {
      return c.json({ ok: false, error: 'This task has no workspace on disk yet' }, 404)
    }
    try {
      await openInEditor(target, session.worktree)
      return c.json({ ok: true })
    } catch (err) {
      return c.json({ ok: false, error: `Could not start ${target.label}: ${(err as Error).message}` }, 500)
    }
  })

  app.get('/branches/:project', async (c) => {
    const path = projectPath(c.req.param('project'))
    if (!path) return c.json({ error: 'Unknown project' }, 404)
    let fetchError: string | undefined
    if (c.req.query('fetch') === '1') {
      const fetched = await fetchOrigin(run, path)
      if (!fetched.ok) fetchError = fetched.error
    }
    const [branches, repoDefault] = await Promise.all([branchesOf(path, c.req.query('fetch') === '1'), readRepoDefault(run, path)])
    return c.json({ repoDefault, branches: searchBranches(branches, c.req.query('q') ?? ''), ...(fetchError ? { fetchError } : {}) })
  })

  app.get('/project-settings/:project', async (c) => {
    const project = c.req.param('project')
    const path = projectPath(project)
    if (!path || !projectSettings) return c.json({ error: 'Unknown project' }, 404)
    return c.json({ ...projectSettings.get(project), repoDefault: await readRepoDefault(run, path) })
  })

  app.put('/project-settings/:project', async (c) => {
    const project = c.req.param('project')
    const path = projectPath(project)
    if (!path || !projectSettings) return c.json({ error: 'Unknown project' }, 404)
    const body = await c.req.json<{ baseBranch?: unknown }>().catch(() => ({} as { baseBranch?: unknown }))
    let baseBranch: string | null = null
    if (typeof body.baseBranch === 'string' && body.baseBranch.trim()) {
      const resolved = await resolveStartBase(run, path, body.baseBranch, null)
      if ('error' in resolved) return c.json({ error: resolved.error }, 400)
      baseBranch = resolved.base?.replace(/^origin\//, '') ?? null
    } else if (body.baseBranch !== null && body.baseBranch !== undefined && body.baseBranch !== '') {
      return c.json({ error: 'baseBranch is a branch name or null' }, 400)
    }
    return c.json({ ...projectSettings.set(project, { baseBranch }), repoDefault: await readRepoDefault(run, path) })
  })

  app.post('/start', async (c) => {
    const r = await prepareStart(await c.req.json<StartInput>(), { reader, startBase })
    if (!r.ok) return c.json({ ok: false, error: r.error }, r.status)
    // a session's own database is made before its terminal spawns; a failure starts it anyway and says why
    let env: { db: string | null; redisIndex: number | null; vars: string[] } | { error: string } | null = null
    const s = r.session
    if (options.sessionEnv && s.sessionDir && (s.type === 'task' || s.type === 'review')) {
      try {
        const made = await options.sessionEnv.provision(s.project, s.sessionDir)
        if (made) env = { db: made.db, redisIndex: made.redisIndex, vars: Object.keys(made.vars) }
      } catch (err) {
        env = { error: err instanceof Error ? err.message : String(err) }
      }
    }
    return c.json({ ok: true, session: r.session, command: r.command, ...(env ? { env } : {}) })
  })

  app.post('/done', async (c) => {
    const { project, task, type, sessionDir } = await c.req.json<{ project: string; task: string; type: string; sessionDir?: string }>()
    // a general session has no cw state, so closing it is what closing its tab does
    if (type === 'general' && sessionDir) {
      const key = `${project}::${sessionDir}`
      options.killSession?.(key)
      options.general?.forget(key)
      options.onSessionDone?.(key)
      return c.json({ ok: true })
    }
    const sessionDirName = sessionDir ?? (type === 'review' ? `review-pr-${task}` : type === 'loop' ? `loop-${task}` : `task-${task}`)
    const args = type === 'review'
      ? ['review', project, task, '--done']
      : type === 'loop'
        ? ['loop', project, task, '--done']
        : ['work', project, task, '--done']

    reviewStates.forget(`${project}::${sessionDirName}`)
    // CW closes the session itself; a failed close leaves it active so nothing is lost silently
    const result = await runCw(cwBin, args, cwDoneTimeoutMs)
    if (result.code === 0) {
      options.onSessionDone?.(`${project}::${sessionDirName}`)
      const session = reader.getSession(project, sessionDirName)
      options.events?.emit('task.done', {
        project, sessionDir: sessionDirName, type: session?.type ?? type, account: session?.account,
        harness: session?.harness, provider: session?.provider, model: session?.model, command: args[0] as 'work' | 'review' | 'loop',
      })
      // done means finished: the session's own database goes with it
      const envError = await options.sessionEnv?.teardown(project, sessionDirName).then(() => null, (err: unknown) => err instanceof Error ? err.message : String(err))
      return c.json({ ok: true, ...(envError ? { envError } : {}) })
    }
    const output = tailOutput(`${result.stdout}\n${result.stderr}`)
    const error = result.timedOut ? [cwDoneTimeoutMessage(cwDoneTimeoutMs), output].filter(Boolean).join('\n') : output || 'cw --done failed'
    return c.json({ ok: false, error }, 500)
  })

  app.post('/move-project', async (c) => {
    const { project, toAccount } = await c.req.json<{ project: string; toAccount: string }>()

    if (!project || !toAccount) {
      return c.json({ ok: false, error: 'Project and target account are required' }, 400)
    }

    if (!ACCOUNT_NAME_RE.test(toAccount)) {
      return c.json({ ok: false, error: 'Invalid account name' }, 400)
    }

    const projects = reader.getProjects()

    if (!projects[project]) {
      return c.json({ ok: false, error: `Project "${project}" not found` }, 404)
    }

    if (projects[project].account === toAccount) {
      return c.json({ ok: false, error: `Project "${project}" is already in account "${toAccount}"` }, 409)
    }

    if (!reader.getAccounts().includes(toAccount)) {
      return c.json({ ok: false, error: `Account "${toAccount}" does not exist` }, 404)
    }

    projects[project] = { ...projects[project], account: toAccount }

    try {
      writeFileSync(join(reader.cwHome, 'projects.json'), JSON.stringify(projects, null, 2))
      return c.json({ ok: true })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error'
      return c.json({ ok: false, error: `Failed to update projects: ${message}` }, 500)
    }
  })

  app.post('/delete-project', async (c) => {
    const { project, deleteFiles } = await c.req.json<{ project: string; deleteFiles: boolean }>()
    // The session folder is removed recursively, so a name like `..` must never reach rmSync
    const sessionsDir = sessionFolder(reader.cwHome, project)
    if (!sessionsDir) return c.json({ ok: false, error: 'Invalid project name' }, 400)

    // Get project path before removing from CW
    const projects = reader.getProjects()
    const projPath = projects[project]?.path

    // Unregister from CW
    try {
      execFileSync(cwBin, ['project', 'remove', project, '--yes'], { encoding: 'utf-8', timeout: 10000, stdio: 'pipe', env: envWithoutHarness() })
    } catch {
      // May not be registered, continue anyway
    }
    options.onProjectRemoved?.(project)

    // Always clean up session data for this project
    if (existsSync(sessionsDir)) {
      try { rmSync(sessionsDir, { recursive: true, force: true }) } catch {}
    }

    // Delete project files if requested
    if (deleteFiles && projPath) {
      try {
        rmSync(projPath, { recursive: true, force: true })
      } catch {
        return c.json({ ok: true, filesDeleted: false, reason: 'Failed to delete directory' })
      }
    }

    return c.json({ ok: true, filesDeleted: deleteFiles && !!projPath })
  })

  // Resolve a user-supplied path, expanding ~ and resolving relative to home.
  // Returns null if the result would escape allowed roots.
  const resolveBrowsePath = (input: string): string | null => {
    const home = homedir()
    let p = input.trim()
    if (!p) p = home
    if (p === '~' || p.startsWith('~/')) p = join(home, p.slice(1).replace(/^\//, ''))
    if (!isAbsolute(p)) return null
    return resolve(p)
  }

  app.get('/browse-dirs', (c) => {
    const requested = c.req.query('path') ?? '~'
    const target = resolveBrowsePath(requested)
    if (!target) {
      return c.json({ ok: false, error: 'Path must be absolute or start with ~' }, 400)
    }

    if (!existsSync(target)) {
      return c.json({ ok: false, error: `Path does not exist: ${target}` }, 404)
    }

    let stat
    try { stat = statSync(target) } catch {
      return c.json({ ok: false, error: 'Cannot stat path' }, 500)
    }
    if (!stat.isDirectory()) {
      return c.json({ ok: false, error: 'Not a directory' }, 400)
    }

    let entries: Dirent[] = []
    try {
      entries = readdirSync(target, { withFileTypes: true })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error'
      return c.json({ ok: false, error: `Cannot read directory: ${message}` }, 500)
    }

    const dirs = entries
      .filter(entry => entry.isDirectory() && !entry.name.startsWith('.'))
      .map(({ name }) => {
        const full = join(target, name)
        return { name, path: full, isGitRepo: existsSync(join(full, '.git')) }
      })
      .sort((a, b) => a.name.localeCompare(b.name))

    const parent = dirname(target)
    return c.json({
      ok: true,
      path: target,
      parent: parent === target ? null : parent,
      home: homedir(),
      isGitRepo: existsSync(join(target, '.git')),
      entries: dirs,
    })
  })

  app.post('/register-project', async (c) => {
    const { path: rawPath, account, alias, type } = await c.req.json<{
      path: string; account: string; alias?: string; type?: string
    }>()

    if (!rawPath || !account) {
      return c.json({ ok: false, error: 'Path and account are required' }, 400)
    }

    if (!ACCOUNT_NAME_RE.test(account)) {
      return c.json({ ok: false, error: 'Invalid account name' }, 400)
    }

    const projectPath = resolveBrowsePath(rawPath)
    if (!projectPath) {
      return c.json({ ok: false, error: 'Path must be absolute or start with ~' }, 400)
    }

    if (!existsSync(projectPath)) {
      return c.json({ ok: false, error: `Path does not exist: ${projectPath}` }, 404)
    }

    if (!existsSync(join(projectPath, '.git'))) {
      return c.json({ ok: false, error: 'Selected directory is not a git repository' }, 400)
    }

    if (!reader.getAccounts().includes(account)) {
      return c.json({ ok: false, error: `Account "${account}" does not exist` }, 404)
    }

    const projectName = (alias?.trim() || basename(projectPath)).trim()
    if (reader.getProjects()[projectName]) {
      return c.json({ ok: false, error: `Project "${projectName}" is already registered` }, 409)
    }

    const args = ['project', 'register', projectPath, '--account', account]
    if (alias?.trim()) args.push('--alias', alias.trim())
    if (type?.trim()) args.push('--type', type.trim())

    try {
      await execFileAsync(cwBin, args, { encoding: 'utf-8', timeout: 30000, env: envWithoutHarness() })
      options.events?.emit('project.registered', { project: projectName, path: projectPath })
      return c.json({ ok: true, project: projectName })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error'
      return c.json({ ok: false, error: `Failed to register project: ${message}` }, 500)
    }
  })

  return app
}
