import { AutoApprove } from './auto-approve.js'
import { SessionUpdates } from './session-updates.js'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import type { Context } from 'hono'
import { ForgeDB } from './db.js'
import { ModuleLoader } from './modules.js'
import { ActionRunner } from './runner.js'
import { validateParams } from './action-params.js'
import type { LegacyActionDef as ActionDef } from '@forge-dev/sdk'
import { join, basename, resolve } from 'node:path'
import { readdirSync, statSync, existsSync } from 'node:fs'
import type { IForgeDB } from './db-interface.js'
import { bearerAuth, mountAuthRoute, remoteAuthProblem } from './auth.js'
import { localOriginGuard } from './origin-guard.js'
import { CWReader } from './cw-reader.js'
import { cwRoutes, resolveCwBin } from './cw-routes.js'
import { skillRoutes } from './skill-routes.js'
import { PTYManager, slashLine } from './pty-manager.js'
import { launchSession } from './cw-start.js'
import { StateTracker, remoteClassifierFromEnv } from './session-state.js'
import { createStateLog } from './state-log.js'
import { ClaudeHooks, HOOK_PATH, SESSION_HEADER, TOKEN_HEADER } from './claude-hooks.js'
import type { HookEvent } from './session-state.js'
import { SubagentTracker, readSubagentTranscript, toolTarget } from './subagents.js'
import { createTerminalWss } from './pty-routes.js'
import { createShellWss } from './shell-routes.js'
import { ShellManager } from './shell-manager.js'
import { attachUpgrades } from './ws-upgrade.js'
import { Repositories } from './repositories.js'
import { ProjectPages } from './project-pages.js'
import { projectPagesRoutes } from './project-pages-routes.js'
import { recentLaunch, pendingSessions } from './cw-start.js'
import { LoginManager } from './login-manager.js'
import { GeneralSessions } from './general-sessions.js'
import { liveframeRoutes } from './liveframe-routes.js'
import { kiokuRoutes } from './kioku-routes.js'
import { infraRoutes } from './infra-routes.js'
import { Infra } from './docker-infra.js'
import { SessionEnvs, composeUpWith, envHolders } from './session-envs.js'
import { voiceRoutes } from './voice-routes.js'
import { Voice } from './voice.js'
import { ModuleHost, type LoadedModule } from './module-host.js'
import { moduleRoutes } from './module-routes.js'
import { ModuleInstaller } from './module-install.js'
import { createCwDeps } from './module-cw.js'
import { runAgent } from './agent-runner.js'
import { StartInstructions } from './start-instructions.js'
import { startInstructionsRoutes } from './start-instructions-routes.js'
import { createLimiter, createReviewStates, createRunner, runCommand } from './task-review.js'
import { ProjectSettings, startBaseResolver } from './project-settings.js'
import { JobScheduler } from './module-jobs.js'
import { ModuleEvents } from './module-events.js'
import type { CWSession } from './cw-types.js'
import { Kioku } from './kioku.js'
import { installsOf } from './plugins.js'
import { KeepAwake } from './keep-awake.js'
import { PushNotifier, pushLabel } from './push.js'
import { readPhoneSettings } from './phone-settings.js'
import { PhoneDevices } from './phone-devices.js'
import { PhoneAccess } from './phone-access.js'
import { phoneRoutes } from './phone-routes.js'
import type { SessionStateEntry } from './session-state.js'
import { phoneSessionRoutes } from './phone-session-routes.js'
import { claudeTranscriptPath } from './conversation.js'

interface ServerOptions {
  dataDir: string
  port?: number
  db?: IForgeDB
  authToken?: string
  localOnly?: boolean
  // carpeta de CW (por defecto ~/.cw); los tests la cambian
  cwDir?: string
  // carpeta con los módulos incluidos (BUNDLED_MODULES); sin ella solo se leen los instalados
  bundledModulesDir?: string
  // node_modules where Forge itself is installed, searched for @forge-dev/mod-* packages
  forgeNodeModules?: string
  // versión de Forge que reporta /api/health
  version?: string
  // opens the phone listener (start.ts serves the phone gateway there); without it Phone access cannot turn on
  phoneListen?: (host: string, port: number) => Promise<{ close: () => void }>
}

// An event carries tool input and output, which can be megabytes after a large Read. Forge keeps a few short
// fields; past this size it reads them from the head of the JSON, where Claude Code writes them.
const HOOK_BODY_MAX = 256 * 1024
const HOOK_FIELD_MAX = 200
const HOOK_PATH_MAX = 1024
const PROMPT_WORDS_MAX = 90
const HOOK_HEAD_FIELDS = ['hook_event_name', 'session_id', 'source', 'notification_type', 'agent_id', 'agent_type', 'tool_name', 'transcript_path'] as const

export function parseHookEvent(raw: string): HookEvent | null {
  let body: Record<string, unknown> = {}
  if (raw.length <= HOOK_BODY_MAX) {
    try {
      const parsed: unknown = JSON.parse(raw)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
      body = parsed as Record<string, unknown>
    } catch {
      return null
    }
  } else {
    const head = raw.slice(0, 8192)
    for (const field of HOOK_HEAD_FIELDS) {
      const m = new RegExp(`"${field}"\\s*:\\s*"([^"\\\\]{1,${HOOK_PATH_MAX}})"`).exec(head)
      if (m) body[field] = m[1]
    }
  }
  const text = (value: unknown, max = HOOK_FIELD_MAX) => (typeof value === 'string' && value.length > 0 && value.length <= max ? value : undefined)
  const name = text(body.hook_event_name)
  if (!name) return null
  const event: HookEvent = { name, sessionId: text(body.session_id), source: text(body.source), notificationType: text(body.notification_type) }
  const extra: Partial<HookEvent> = {
    agentId: text(body.agent_id),
    agentType: text(body.agent_type),
    toolName: text(body.tool_name),
    transcriptPath: text(body.transcript_path, HOOK_PATH_MAX),
    agentTranscriptPath: text(body.agent_transcript_path, HOOK_PATH_MAX),
  }
  if (extra.toolName && body.tool_input) {
    extra.toolTarget = toolTarget(extra.toolName, body.tool_input)
    const input = body.tool_input as Record<string, unknown>
    const description = text(input.description)
    if ((extra.toolName === 'Agent' || extra.toolName === 'Task') && description) extra.task = { description, subagentType: text(input.subagent_type) }
  }
  if (name === 'UserPromptSubmit' && typeof body.prompt === 'string') {
    const line = body.prompt.replace(/\s+/g, ' ').trim()
    if (line) extra.prompt = line.length > PROMPT_WORDS_MAX ? `${line.slice(0, PROMPT_WORDS_MAX - 1)}…` : line
  }
  if (name === 'SubagentStop' && extra.agentId && Array.isArray(body.background_tasks)) {
    const mine = (body.background_tasks as Array<Record<string, unknown>>).find(t => t && t.id === extra.agentId)
    extra.description = text(mine?.description)
  }
  for (const [k, v] of Object.entries(extra)) if (v !== undefined) (event as unknown as Record<string, unknown>)[k] = v
  return event
}

export function createForgeServer(options: ServerOptions) {
  const { dataDir, db: externalDb, authToken, localOnly = true } = options
  const authProblem = remoteAuthProblem(localOnly, authToken)
  if (authProblem) throw new Error(authProblem)
  const dbPath = join(dataDir, 'forge.db')
  const modulesDir = join(dataDir, 'modules')

  const db: IForgeDB = externalDb ?? new ForgeDB(dbPath)
  const loader = new ModuleLoader(modulesDir, options.bundledModulesDir)
  const runner = new ActionRunner()

  loader.discover()

  const app = new Hono()
  // The API starts agents and deletes files, so a local server only answers its own machine
  app.use('*', localOnly ? localOriginGuard({ authToken }) : cors())
  // Nothing frames the console; refusing frames stops another site from overlaying its click-only actions
  app.use('*', async (c, next) => {
    await next()
    c.header('X-Frame-Options', 'DENY')
    c.header('Content-Security-Policy', "frame-ancestors 'none'")
  })

  if (authToken) {
    app.use('/api/*', bearerAuth(authToken))
    mountAuthRoute(app, authToken)
  }

  const cwReader = new CWReader(options.cwDir)
  const generalSessions = new GeneralSessions(join(dataDir, 'general-sessions.json'))
  const loginManager = new LoginManager(resolveCwBin(cwReader.cwHome))
  // The Docker socket belongs to this machine, so a server reachable from others does not expose it
  // set once SessionEnvs exists below; Infra needs it and SessionEnvs needs Infra
  let envsRef: SessionEnvs | null = null
  const infra = localOnly ? new Infra({
    settingsFile: join(dataDir, 'infra.json'),
    sessions: () => cwReader.getSpaces(),
    projects: () => cwReader.getProjects(),
    // a project's Postgres and Redis that hold open sessions' environments are in use, not idle
    holders: () => {
      const envs = envsRef
      if (!envs) return {}
      const open = cwReader.getSpaces().flatMap(s => (s.status === 'active' && s.sessionDir ? [{ project: s.project, sessionDir: s.sessionDir, label: s.task || (s.pr ? `PR #${s.pr}` : '') || s.sessionDir }] : []))
      return envHolders(envs.sessions(), envs.configs(), open)
    },
  }) : null
  const sessionEnvs = infra ? new SessionEnvs({
    dataDir,
    call: () => infra.docker(),
    report: async (fresh?: boolean) => (await infra.status(fresh)).report,
    projects: () => cwReader.getProjects(),
    composeUp: composeUpWith(() => infra.socketPath()),
  }) : null
  envsRef = sessionEnvs
  // a base copy older than its project's refreshDays is made again, hourly, whenever nothing uses the source
  if (sessionEnvs) {
    const refresh = () => { sessionEnvs.refreshStale().catch(() => {}) }
    setTimeout(refresh, 120_000).unref?.()
    setInterval(refresh, 3_600_000).unref?.()
  }

  // writes into ~/.cw, so only a Forge on this machine edits it
  if (localOnly) {
    const startInstructions = new StartInstructions({
      file: join(dataDir, 'start-instructions.json'),
      cwHome: cwReader.cwHome,
      projectAccount: (project) => cwReader.getProjects()[project]?.account || null,
      run: (i) => runAgent(i, { cwHome: cwReader.cwHome }),
    })
    app.route('/api/cw/start-instructions', startInstructionsRoutes(startInstructions))
  }
  // a project's page, its repository link and a session's shell are for this machine's own console
  const projectPages = localOnly ? new ProjectPages(join(dataDir, 'project-pages')) : null
  if (projectPages) {
    app.route('/api/cw/project-pages', projectPagesRoutes(projectPages, (project) => Object.hasOwn(cwReader.getProjects(), project)))
    const repositories = new Repositories({ run: runCommand, projects: () => cwReader.getProjects() })
    app.get('/api/cw/repositories', async (c) => c.json({ repositories: await repositories.list(c.req.query('fresh') === '1') }))
  }
  const shells = localOnly ? new ShellManager({
    session: (project, sessionDir) => {
      const key = `${project}::${sessionDir}`
      return cwReader.getSession(project, sessionDir) ?? generalSessions.get(key) ?? pendingSessions.get(key) ?? recentLaunch(key) ?? null
    },
    projectPath: (project) => cwReader.getProjects()[project]?.path ?? null,
    generalDir: join(dataDir, 'general'),
    baseEnv: () => ptyManager.baseEnv?.() ?? null,
    sessionEnv: (project, sessionDir) => ptyManager.sessionEnv?.(project, sessionDir) ?? null,
  }) : null
  const onProjectRemoved = (project: string) => {
    shells?.killProject(project)
    // a project CW could not unregister keeps what the person wrote about it
    if (!projectPages || Object.hasOwn(cwReader.getProjects(), project)) return
    try {
      projectPages.remove(project)
    } catch (err) {
      console.warn(`[project-pages] could not remove the page of ${project}: ${(err as Error).message}`)
    }
  }
  const reviewStates = createReviewStates({ run: runCommand, limitGh: createLimiter(4), exists: existsSync })
  const sessionUpdates = localOnly ? new SessionUpdates({
    file: join(dataDir, 'session-updates.json'),
    liveKeys: () => ptyManager.liveKeys(),
    // tasks and reviews CW keeps active are watched with their terminal closed too, more slowly
    closedSessions: () => cwReader.getSpaces()
      .filter(s => s.status === 'active' && (s.type === 'task' || s.type === 'review'))
      .map(s => ({ key: `${s.project}::${s.sessionDir ?? ''}`, lastOpened: s.last_opened || null }))
      .filter(s => !s.key.endsWith('::')),
    onNew: (key, items) => { void push?.onUpdates(key, items.map(i => ({ where: i.where, kind: i.kind }))).catch(() => {}) },
    getSession: (project, sessionDir) => cwReader.getSession(project, sessionDir),
    configDir: (account) => cwReader.accountConfigDir(account),
    paste: (project, sessionDir, text) => ptyManager.paste(project, sessionDir, text),
    pullRequests: async (project, sessionDir, session) =>
      (await reviewStates.get(`${project}::${sessionDir}`, session, cwReader.getProjects()[project]?.path ?? null)).prs.map(pr => ({ url: pr.url, title: pr.title, review: pr.review })),
  }) : null
  const autoApprove = localOnly ? new AutoApprove({
    file: join(dataDir, 'auto-approve.json'),
    getSession: (project, sessionDir) => cwReader.getSession(project, sessionDir),
    pullRequest: async (key, session) => {
      const { pr } = await reviewStates.get(key, session, cwReader.getProjects()[session.project]?.path ?? null, true)
      return pr.status === 'found' ? pr : null
    },
    cwd: (session) => cwReader.getProjects()[session.project]?.path ?? cwReader.cwHome,
    run: runCommand,
    ask: async (account, prompt) => (await runAgent({ account, prompt, allowedTools: [], timeoutMs: 5 * 60_000 }, { cwHome: cwReader.cwHome, isolated: true })).text,
    onResult: (key, view) => { void push?.onAutoApprove(key, view.state).catch(() => {}) },
  }) : null
  app.route('/api/cw', cwRoutes(cwReader, { updates: sessionUpdates ?? undefined, autoApprove: autoApprove ?? undefined, reviewStates, sessionEnv: sessionEnvs ?? undefined, loginManager, localOnly, general: generalSessions, mcpDefaultsFile: join(dataDir, 'mcp-defaults.json'), agentsFile: join(dataDir, 'agent-profiles.json'), projectSettingsFile: join(dataDir, 'project-settings.json'), killSession: (key) => ptyManager.kill(key), onSessionDone: (key) => shells?.kill(key, 'This session is done'), onProjectRemoved, liveMcps: (key) => ptyManager.launchedMcps(key), events: { emit: (name, payload) => moduleEvents.emit(name, payload) } }))
  app.route('/api/skills', skillRoutes(cwReader, { backupDir: join(dataDir, 'skill-backups') }))

  const { remote, shadow, warning } = remoteClassifierFromEnv()
  if (warning) console.warn(`[state] ${warning}`)
  const logPath = process.env.FORGE_STATE_LOG
  if (logPath && !remote) console.warn('[state] FORGE_STATE_LOG only records remote classifier calls; set FORGE_STATE_CLASSIFIER=jev')
  const onRemote = logPath && remote ? createStateLog(logPath, (err) => console.warn(`[state] could not write ${logPath}: ${err.message}`)) : undefined
  let lastStateError = ''
  // keep-awake and push follow every state change
  const stateListeners = new Set<(key: string, entry: SessionStateEntry, prev: SessionStateEntry | undefined) => void>()
  const states = new StateTracker({
    onChange: (key, entry, prev) => { for (const listener of stateListeners) listener(key, entry, prev) },
    remote,
    shadow,
    onRemote,
    onError: (err) => {
      if (err.message !== lastStateError) console.warn(`[state] ${remote?.name ?? 'remote'} classifier failed, using local rules: ${err.message}`)
      lastStateError = err.message
    },
  })
  const subagents = new SubagentTracker()
  // only this machine's own Orky keeps it awake
  const keepAwake = localOnly ? new KeepAwake({ states }) : null
  if (keepAwake) {
    stateListeners.add((key, entry, prev) => keepAwake.onState(key, entry, prev))
    const saved = readPhoneSettings(join(dataDir, 'phone.json'))
    keepAwake.configure({ enabled: saved.keepAwake, mode: saved.keepAwakeMode, waitingHours: saved.waitingHours, batteryWhileWorking: saved.batteryWhileWorking })
  }
  // --- phone access (local mode only): pairing, devices, the phone listener; see phone-access.ts ---
  let mainPort: number | null = null
  const phoneDevices = keepAwake ? new PhoneDevices({ file: join(dataDir, 'devices.json') }) : null
  const phoneAccess = keepAwake && phoneDevices ? new PhoneAccess({
    dataDir,
    run: createRunner(),
    keepAwake,
    devices: phoneDevices,
    mainPort: () => mainPort,
    listen: options.phoneListen ?? (() => Promise.reject(new Error('this Orky was started without a phone listener'))),
    hostOverride: process.env.FORGE_PHONE_HOST || undefined,
  }) : null
  // paired phones hear about sessions that start needing the user
  const push = phoneDevices ? new PushNotifier({
    file: join(dataDir, 'push.json'),
    devices: phoneDevices,
    label: (key) => {
      const sep = key.indexOf('::')
      return pushLabel(cwReader.getSession(key.slice(0, sep), key.slice(sep + 2)) ?? generalSessions.get(key), key.slice(sep + 2))
    },
  }) : null
  if (push) stateListeners.add((key, entry, prev) => push.onState(key, entry, prev))
  if (phoneAccess && phoneDevices) app.route('/api/phone', phoneRoutes(phoneAccess, phoneDevices, push ?? undefined))
  // --- end phone access ---
  const hooks = new ClaudeHooks({ dir: join(dataDir, 'hooks'), cwHome: cwReader.cwHome, warn: (message) => console.warn(message) })
  const ptyManager = new PTYManager(states, hooks, join(dataDir, 'general'))
  if (sessionEnvs) ptyManager.sessionEnv = (project, sessionDir) => sessionEnvs.envFor(project, sessionDir)
  // every session's docker commands go to the runtime Infra reads, whatever the CLI's current context is
  if (infra) ptyManager.baseEnv = () => { const p = infra.socketPath(); return p ? { DOCKER_HOST: `unix://${p}` } : null }
  sessionUpdates?.start()
  autoApprove?.start()
  const terminalWss = createTerminalWss(ptyManager, cwReader, { localOnly, authToken, general: generalSessions })
  const upgradeRoutes = [terminalWss.route, ...(shells ? [createShellWss(shells).route] : [])]

  app.route('/api/liveframe', liveframeRoutes())
  if (infra && sessionEnvs) app.route('/api/infra', infraRoutes(infra, sessionEnvs))
  app.route('/api/voice', voiceRoutes(new Voice({ modelPath: process.env.FORGE_WHISPER_MODEL || join(dataDir, 'models', 'ggml-small.bin') })))
  const kioku = new Kioku({ projects: () => cwReader.getProjects(), pluginInstalls: () => installsOf(cwReader, 'kioku') })
  app.route('/api/kioku', kiokuRoutes(kioku, {
    type: (project, sessionDir, text) => ptyManager.typeLine(project, sessionDir, text),
    // kioku's plugin, and so its skill, exists only for Claude Code
    canRemember: (project, sessionDir) => cwReader.getSession(project, sessionDir)?.harness === 'claude',
  }))

  const jobs = new JobScheduler({
    onResult: (id, jobId, error) => {
      const status = moduleHost.get(id)?.status
      if (status) status.lastJobError = error ? `${jobId}: ${error}` : undefined
      if (error) console.warn(`[module ${id}] job ${jobId}: ${error}`)
    },
  })
  const moduleEvents = new ModuleEvents({
    onError: (id, message) => {
      const status = moduleHost.get(id)?.status
      if (status) status.lastEventError = message
      console.warn(`[module ${id}] ${message}`)
    },
  })
  const startModule = (mod: LoadedModule) => {
    for (const job of mod.server?.jobs ?? []) jobs.start(mod.status.id, job, mod.ctx)
  }
  const moduleHost = new ModuleHost({
    modulesDir,
    bundledDir: options.bundledModulesDir,
    forgeNodeModules: options.forgeNodeModules,
    devFile: join(dataDir, 'dev-modules.json'),
    localOnly,
    deps: {
      db,
      reader: cwReader,
      runner,
      cw: createCwDeps({ reader: cwReader, manager: ptyManager, states, general: generalSessions, startBase: startBaseResolver(cwReader, new ProjectSettings(join(dataDir, 'project-settings.json')), createRunner()) }),
      agent: { run: (i) => runAgent(i, { cwHome: cwReader.cwHome }) },
    },
    hooks: {
      loaded: (mod) => {
        for (const sub of mod.server?.events ?? []) moduleEvents.subscribe(mod.status.id, sub, mod.ctx)
        startModule(mod)
      },
      unloading: (mod) => {
        jobs.stopModule(mod.status.id)
        moduleEvents.unsubscribeModule(mod.status.id)
      },
      settingsChanged: (mod) => {
        jobs.stopModule(mod.status.id)
        startModule(mod)
        moduleEvents.emitTo(mod.status.id, 'module.settings.changed', { moduleId: mod.status.id })
      },
    },
  })
  const sessionEvent = (s: CWSession) => ({
    project: s.project, sessionDir: s.sessionDir ?? '', type: s.type, account: s.account, harness: s.harness, provider: s.provider, model: s.model,
  })
  ptyManager.onLifecycle = (event, session) => moduleEvents.emit(event === 'started' ? 'session.started' : 'session.ended', sessionEvent(session))
  const modulesReady = moduleHost.scan().catch((err: Error) => console.error(`[modules] scan failed: ${err.message}`))
  // npm can take minutes on a slow network; team mode never installs from the console
  const installer = localOnly ? new ModuleInstaller({ modulesDir, host: moduleHost, run: createRunner(undefined, 5 * 60_000) }) : undefined
  app.route('/api/modules', moduleRoutes(moduleHost, { db, ready: modulesReady, installer }))

  // states only, never terminal text
  app.get('/api/cw/session-states', (c) => c.json({ classifier: states.remoteName ?? 'local', shadow: states.isShadow, states: states.snapshot() }))

  // a Claude Code session's subagents, from its hooks: task, state, current tool; never their output
  app.get('/api/cw/subagents/:project/:sessionDir', (c) => c.json(subagents.view(`${c.req.param('project')}::${c.req.param('sessionDir')}`)))

  // one subagent's transcript, read from the path its own hooks gave; the client names only the agent id
  app.get('/api/cw/subagents/:project/:sessionDir/:agentId', async (c) => {
    const path = subagents.transcriptPath(`${c.req.param('project')}::${c.req.param('sessionDir')}`, c.req.param('agentId'))
    const transcript = path ? await readSubagentTranscript(path) : null
    if (!transcript) return c.json({ error: path ? 'The subagent has not written its transcript yet' : 'Unknown subagent' }, 404)
    return c.json(transcript)
  })

  // Claude Code's own hooks report here with the token Forge gave that one session, never FORGE_AUTH_TOKEN
  app.post(HOOK_PATH, async (c) => {
    let key = ''
    try { key = decodeURIComponent(c.req.header(SESSION_HEADER) ?? '') } catch { /* stays empty and fails verify */ }
    if (!hooks.verify(key, c.req.header(TOKEN_HEADER))) return c.json({ error: 'Unauthorized' }, 401)
    const raw = await c.req.text()
    const event = parseHookEvent(raw)
    if (!event) return c.json({ error: 'A JSON object with hook_event_name is required' }, 400)
    if (states.hookEvent(key, event)) {
      subagents.event(key, event)
      generalSessions.noteHook(key, event)
    }
    // an empty answer leaves every decision, a permission included, to Claude Code
    return c.body(null, 204)
  })

  app.post('/api/cw/terminal/kill', async (c) => {
    const { project, sessionDir } = await c.req.json<{ project: string; sessionDir: string }>()
    const sessionId = `${project}::${sessionDir}`
    // a general session stays listed, so it can be resumed; Mark done (/api/cw/done) is what forgets it
    ptyManager.kill(sessionId)
    return c.json({ ok: true })
  })

  // types a plugin's slash command into a live Claude Code session, as Remember types its note
  app.post('/api/cw/terminal/command', async (c) => {
    const { project, sessionDir, line } = await c.req.json<{ project?: string; sessionDir?: string; line?: string }>().catch(() => ({} as { project?: string; sessionDir?: string; line?: string }))
    const command = slashLine(line)
    if (!project || !sessionDir || !command) return c.json({ error: 'project, sessionDir and a slash command on one line are required' }, 400)
    if (cwReader.getSession(project, sessionDir)?.harness !== 'claude') return c.json({ error: 'only Claude Code sessions run plugin commands' }, 400)
    if (!ptyManager.typeLine(project, sessionDir, command)) return c.json({ error: 'the session has no live terminal' }, 409)
    return c.json({ ok: true })
  })

  // ── Phone: a session's conversation, replies, permission answers and Remote Control ──
  {
    const sessionOf = (project: string, sessionDir: string): CWSession | null =>
      cwReader.getSession(project, sessionDir) ?? generalSessions.get(`${project}::${sessionDir}`) ?? null
    app.route('/api/cw', phoneSessionRoutes({
      session: sessionOf,
      state: (key) => states.get(key),
      readScreen: (key) => states.readScreen(key),
      hasTerminal: (key) => ptyManager.has(key),
      write: (key, data) => {
        const live = ptyManager.get(key)
        if (!live) return false
        live.pty.write(data)
        return true
      },
      typeLine: (project, sessionDir, text) => ptyManager.typeLine(project, sessionDir, text),
      turnStopped: (key) => states.turnStopped(key),
      // hooks name it while the session runs; a general session keeps it, and CW's session id finds it after a restart
      transcript: (key) => {
        const live = subagents.sessionTranscript(key)
        if (live) return live
        const [project, sessionDir] = [key.slice(0, key.indexOf('::')), key.slice(key.indexOf('::') + 2)]
        const s = sessionOf(project, sessionDir)
        if (s?.transcriptPath?.endsWith('.jsonl')) return s.transcriptPath
        if (!s?.harness_session_id || !s.worktree || !s.account) return null
        return claudeTranscriptPath(cwReader.accountConfigDir(s.account), s.worktree, s.harness_session_id)
      },
    }))
  }

  // ── Phone: resume a session headless ──
  // a session with no terminal (the Mac's console never opened it, or Orky restarted) starts with no browser tab;
  // one already live is left as it is
  app.post('/api/cw/launch/:project/:sessionDir', (c) => {
    const outcome = launchSession(c.req.param('project'), c.req.param('sessionDir'), { reader: cwReader, manager: ptyManager, general: generalSessions })
    if (outcome === 'unknown') return c.json({ error: 'Unknown session' }, 404)
    if (outcome === 'failed') return c.json({ error: 'The session\'s terminal could not start' }, 500)
    return c.json({ ok: true, live: outcome === 'live' })
  })

  // ── Phone: read-only terminal screen ──
  // what a session's terminal shows, read through its headless emulator, for the phone's read-only view; nothing can be typed here
  const SCREEN_ROWS = 120
  app.get('/api/cw/screen/:project/:sessionDir', async (c) => {
    const text = await states.readScreen(`${c.req.param('project')}::${c.req.param('sessionDir')}`)
    if (text === null) return c.json({ error: 'The session has no live terminal' }, 404)
    return c.json({ screen: text.split('\n').slice(-SCREEN_ROWS).join('\n') })
  })

  async function resolveAction(c: Context): Promise<
    | { action: ActionDef; cwd: string; logId: string; env: Record<string, string> }
    | Response
  > {
    const moduleName = c.req.param('module') as string
    const actionId = c.req.param('action') as string
    const { projectId, cwProject, params } = await c.req.json<{ projectId: string | null; cwProject?: string; params?: unknown }>()

    const action = loader.getAction(moduleName, actionId)
    if (!action) {
      return c.json({ error: 'Action not found' }, 404)
    }

    // values reach the command only as FORGE_PARAM_* env vars, never in the command string
    const checked = validateParams(action, params)
    if ('error' in checked) {
      return c.json({ error: checked.error }, 400)
    }

    // la consola trabaja con proyectos de CW; projectId es el de la base de Forge, de antes
    let cwd: string
    if (cwProject !== undefined) {
      const projects = cwReader.getProjects()
      const path = Object.hasOwn(projects, cwProject) ? projects[cwProject]?.path : undefined
      if (!path) return c.json({ error: `Unknown CW project: ${cwProject}` }, 400)
      cwd = path
    } else {
      cwd = (projectId ? db.getProject(projectId) : undefined)?.path ?? process.cwd()
    }

    const logId = db.logAction({
      projectId: projectId ?? null,
      moduleId: moduleName,
      actionId: actionId,
      command: action.command
    })

    return { action, cwd, logId, env: checked.env }
  }

  app.get('/api/health', (c) => {
    return c.json({
      status: 'ok',
      version: options.version ?? null,
      modules: loader.getLoadedCount()
    })
  })

  app.get('/api/projects', (c) => {
    return c.json(db.listProjects())
  })

  app.post('/api/projects', async (c) => {
    const { name, path } = await c.req.json<{ name: string; path: string }>()
    const id = db.addProject({ name, path })
    const project = db.getProject(id)
    return c.json(project, 201)
  })

  app.delete('/api/projects/:id', (c) => {
    db.removeProject(c.req.param('id'))
    return c.json({ ok: true })
  })

  app.get('/api/modules/available', (c) => {
    const manifests = loader.discover()
    return c.json(manifests)
  })

  app.post('/api/actions/:module/:action', async (c) => {
    const resolved = await resolveAction(c)
    if (resolved instanceof Response) return resolved
    const { action, cwd, logId, env } = resolved

    const result = await runner.exec(action.command, { cwd, env })
    db.completeAction(logId, result.exitCode)

    return c.json({
      logId,
      exitCode: result.exitCode,
      output: result.output,
      timedOut: result.timedOut
    })
  })

  app.post('/api/actions/:module/:action/stream', async (c) => {
    const resolved = await resolveAction(c)
    if (resolved instanceof Response) return resolved
    const { action, cwd, logId, env } = resolved

    return new Response(
      new ReadableStream({
        async start(controller) {
          const encoder = new TextEncoder()
          const send = (event: string, data: unknown) => {
            controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
          }

          send('start', { logId, command: action.command })

          const result = await runner.exec(action.command, {
            cwd,
            env,
            onData: (chunk) => send('output', { chunk })
          })

          db.completeAction(logId, result.exitCode)
          send('done', { exitCode: result.exitCode, timedOut: result.timedOut })
          controller.close()
        }
      }),
      {
        headers: {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive'
        }
      }
    )
  })

  app.get('/api/action-logs', (c) => {
    const moduleId = c.req.query('moduleId')
    const limitStr = c.req.query('limit')
    const limit = limitStr ? parseInt(limitStr, 10) : undefined
    return c.json(db.listActionLogs({ moduleId, limit }))
  })

  app.get('/api/registry/search', async (c) => {
    const q = c.req.query('q') ?? 'forge-dev'
    try {
      const npmRes = await globalThis.fetch(
        `https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(q)}+keywords:forge-module&size=20`
      )
      const data = await npmRes.json() as { objects?: { package: { name: string; version: string; description: string } }[] }
      const results = (data.objects ?? []).map(o => ({
        name: o.package.name,
        version: o.package.version,
        description: o.package.description
      }))
      return c.json({ results })
    } catch {
      return c.json({ results: [] })
    }
  })

  app.get('/api/filesystem/browse', (c) => {
    const home = process.env.HOME ?? '/tmp'
    const dir = resolve(c.req.query('path') ?? process.cwd())
    if (!dir.startsWith(home)) {
      return c.json({ error: 'Access denied: path must be within home directory' }, 403)
    }
    if (!existsSync(dir)) {
      return c.json({ error: 'Directory not found' }, 404)
    }
    try {
      const entries = readdirSync(dir, { withFileTypes: true })
      const dirs = entries
        .filter(e => e.isDirectory() && !e.name.startsWith('.'))
        .map(e => ({
          name: e.name,
          path: join(dir, e.name),
          hasPackageJson: existsSync(join(dir, e.name, 'package.json')),
          hasGit: existsSync(join(dir, e.name, '.git'))
        }))
        .sort((a, b) => a.name.localeCompare(b.name))
      return c.json({
        current: dir,
        name: basename(dir),
        parent: join(dir, '..'),
        directories: dirs
      })
    } catch {
      return c.json({ error: 'Cannot read directory' }, 500)
    }
  })

  const fetch = (path: string, init?: RequestInit) => {
    return app.request(path, init)
  }

  return {
    app,
    fetch,
    attachTerminalWs: (server: import('node:http').Server) => attachUpgrades(server, upgradeRoutes, { localOnly, authToken }),
    // the hook settings carry the port, so they are written once the server listens
    listening: (port: number, host?: string) => { mainPort = port; return hooks.listen(port, host) },
    hooks,
    // tests start tracking a key as a terminal would
    states,
    modulesReady,
    keepAwake,
    stateListeners,
    // null in team mode
    phone: phoneAccess && phoneDevices ? { access: phoneAccess, devices: phoneDevices } : null,
    close: () => { sessionUpdates?.dispose(); autoApprove?.dispose(); push?.dispose(); phoneAccess?.dispose(); keepAwake?.dispose(); moduleHost.close(); shells?.dispose(); ptyManager.dispose(); states.dispose(); loginManager.dispose(); kioku.dispose(); db.close() }
  }
}
