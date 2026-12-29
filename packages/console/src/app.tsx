import { render } from 'preact'
import { useState, useEffect, useCallback, useMemo, useRef } from 'preact/hooks'
import { Shell, sidebarOpen, toggleTheme } from './shell.js'
import { NAV, Sidebar, type View } from './components/Sidebar.js'
import { CommandPalette, type PaletteItem } from './components/CommandPalette.js'
import { loadHarnesses } from './hooks/useHarnesses.js'
import { loadAgents } from './hooks/useModels.js'
import { loadEditors } from './hooks/useEditors.js'
import { loadSkills } from './hooks/useSkills.js'
import { TaskList } from './pages/TaskList.js'
import { TaskDetail } from './pages/TaskDetail.js'
import { NewTask } from './pages/NewTask.js'
import { Skills } from './pages/Skills.js'
import { Qa } from './pages/Qa.js'
import { Agents } from './pages/Agents.js'
import { Prototypes } from './pages/Prototypes.js'
import { Memory } from './pages/Memory.js'
import { Infra } from './pages/Infra.js'
import { Phone } from './pages/Phone.js'
import { ModuleView } from './pages/ModuleView.js'
import { ConfirmActionHost } from './components/ConfirmAction.js'
import { AddModule } from './components/AddModule.js'
import { addModuleOpen, modules, sidebarModules, watchModules } from './hooks/useModules.js'
import { watchModuleNotifications } from './hooks/useModuleNotifications.js'
import { CreateProjectModal } from './pages/CreateProjectModal.js'
import { Accounts } from './pages/Accounts.js'
import { TopBar } from './components/TopBar.js'
import { VoiceCommand, listenForCommand } from './components/VoiceCommand.js'
import type { ProjectMap } from './components/StartCard.js'
import { CloseTaskDialog, type CloseRequest } from './components/CloseTaskDialog.js'
import { EmptyState, showToast } from '@forge-dev/ui'
import type { CWSession, SkillEntry, PluginEntry } from '@forge-dev/core'
import { QUICK_TYPES, projectOf, sessionKey, sessionLabel, stateLabel } from './config/types.js'
import { docTitle, isTypingTarget, stateCounts, unlistedSessions } from './config/lane.js'
import { activeSessionKey, sessionStates, watchSessionStates } from './hooks/useSessionStates.js'
import { notify } from './state/notifications.js'
import { onUpdateCountsRise, updatesDrawerFor } from './hooks/useSessionUpdates.js'
import { buildProposeDescription, proposeTaskName } from './config/plugins.js'
import { setStartInput, startAccount, startProject, typeOverride } from './state/startTask.js'
import { useTabManager } from './hooks/useTabManager.js'
import { useTaskFilters } from './hooks/useTaskFilters.js'
import { loadReviewState, refreshReviewStates } from './hooks/useTaskReview.js'
import { watchAutoApproves } from './hooks/useAutoApprove.js'
import { settledText } from './config/review.js'
import { pageRequest, sessionRequest, startRequest } from './state/moduleNav.js'
import { quickStart } from './config/quickStart.js'
import './styles/theme.css'
import 'virtual:uno.css'

function App() {
  const [spaces, setSpaces] = useState<CWSession[]>([])
  const [projects, setProjects] = useState<ProjectMap>({})
  const [accounts, setAccounts] = useState<string[]>([])
  const [loading, setLoading] = useState(true)

  const [view, setView] = useState<View>('list')
  const [newTaskOpen, setNewTaskOpen] = useState(false)
  const [frameCount, setFrameCount] = useState<number | null>(null)

  // Create Project modal
  const [showCreateProject, setShowCreateProject] = useState(false)


  useEffect(() => {
    void loadHarnesses()
    void loadAgents()
    void loadEditors()
    fetch('/api/liveframe/frames').then(r => r.json() as Promise<unknown[]>).then(l => setFrameCount(l.length)).catch(() => {})
  }, [])

  const fetchData = useCallback(async () => {
    try {
      const [spacesRes, projectsRes, accountsRes] = await Promise.all([
        fetch('/api/cw/spaces'),
        fetch('/api/cw/projects'),
        fetch('/api/cw/accounts'),
      ])
      setSpaces(await spacesRes.json() as CWSession[])
      setProjects(await projectsRes.json() as ProjectMap)
      setAccounts(await accountsRes.json() as string[])
      refreshReviewStates()
    } catch {
      showToast('Failed to connect to server', 'error')
    } finally {
      setLoading(false)
    }
  }, [])

  /** Fetch after a short delay, then again after a longer one to catch async state changes */
  const refreshAfterAction = useCallback(() => {
    setTimeout(fetchData, 500)
    setTimeout(fetchData, 2500)
  }, [fetchData])

  useEffect(() => { fetchData() }, [fetchData])

  // sessions started elsewhere (the phone, a module, CW in a shell) reach the list without a reload:
  // a live terminal the list does not hold refetches it, once per new set, and so does coming back to the tab
  const spacesRef = useRef(spaces)
  spacesRef.current = spaces
  useEffect(() => {
    let seen = ''
    const stop = sessionStates.subscribe((states) => {
      const unlisted = unlistedSessions(spacesRef.current, states).join('\n')
      if (unlisted && unlisted !== seen) void fetchData()
      seen = unlisted
    })
    const onVisible = () => { if (document.visibilityState === 'visible') void fetchData() }
    document.addEventListener('visibilitychange', onVisible)
    return () => { stop(); document.removeEventListener('visibilitychange', onVisible) }
  }, [fetchData])

  const tabs = useTabManager({ spaces, loading, onFetchData: fetchData })

  const filters = useTaskFilters({ spaces, accounts, projects })

  const hasProjects = Object.keys(projects).length > 0

  const handleNewTask = (type?: string) => {
    const quick = QUICK_TYPES.find(t => t.key === type)
    if (quick) typeOverride.value = quick.key
    setNewTaskOpen(true)
  }

  const [closeRequest, setCloseRequest] = useState<CloseRequest | null>(null)

  const performClose = useCallback(async (session: CWSession, onClosed?: () => void) => {
    try {
      const res = await fetch('/api/cw/done', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project: session.project,
          task: session.type === 'review' ? session.pr : session.task,
          type: session.type,
          sessionDir: session.sessionDir,
        }),
      })
      const result = await res.json() as { ok: boolean; error?: string }
      if (result.ok) {
        showToast('Task closed', 'info')
        onClosed?.()
        refreshAfterAction()
      } else {
        const error = result.error ?? 'cw --done failed'
        console.error(`[forge] closing ${session.project}/${session.task ?? session.pr} failed:\n${error}`)
        showToast(error.split('\n')[0], 'error')
      }
    } catch {
      showToast('Failed to close the task', 'error')
    }
  }, [refreshAfterAction])

  // checks the task first and only asks when closing could lose work or cut a review short
  const requestClose = useCallback(async (session: CWSession, onClosed?: () => void) => {
    const entry = await loadReviewState(session, true)
    if (entry.state && entry.state.closeWarnings.length === 0) {
      await performClose(session, onClosed)
      return
    }
    setCloseRequest({ session, state: entry.state, error: entry.error, onClosed })
  }, [performClose])

  
  const closeDialog = (
    <CloseTaskDialog
      request={closeRequest}
      onCancel={() => setCloseRequest(null)}
      onConfirm={async () => {
        const request = closeRequest
        if (!request) return
        // the dialog stays open until cw --done settles, so Close task shows its spinner
        try {
          await performClose(request.session, request.onClosed)
        } finally {
          setCloseRequest(null)
        }
      }}
    />
  )

  const navigate = useCallback((next: View) => {
    sidebarOpen.value = false
    if (!tabs.showList) tabs.goToList()
    setNewTaskOpen(false)
    setView(next)
  }, [tabs.showList, tabs.goToList])

  const handleGoToList = useCallback(() => navigate('list'), [navigate])

  const closeNewTask = useCallback(() => setNewTaskOpen(false), [])

  const selectProject = useCallback((project: string) => {
    filters.setFilterProject(filters.filterProject === project ? null : project)
    // the memory page filters by the same project, so picking one there stays there
    navigate(view === 'memory' ? 'memory' : 'list')
  }, [filters.filterProject, filters.setFilterProject, navigate, view])

  const openMemory = useCallback((project: string) => {
    filters.setFilterProject(project)
    navigate('memory')
  }, [filters.setFilterProject, navigate])

  const openSession = useCallback((session: CWSession) => {
    sidebarOpen.value = false
    setNewTaskOpen(false)
    tabs.openTab(session)
  }, [tabs.openTab])

  const [paletteOpen, setPaletteOpen] = useState(false)
  const closePalette = useCallback(() => setPaletteOpen(false), [])
  const openPalette = useCallback(() => setPaletteOpen(true), [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey
      const key = e.key.toLowerCase()
      if (mod && key === 'j') {
        e.preventDefault()
        toggleTheme()
        return
      }
      if (mod && key === 'k') {
        e.preventDefault()
        if (paletteOpen) setPaletteOpen(false)
        else openPalette()
        return
      }
      if (isTypingTarget(e.target) || mod || e.altKey || paletteOpen || newTaskOpen || showCreateProject) return
      if (e.key === '/') { e.preventDefault(); openPalette() }
      else if (key === 'n') { e.preventDefault(); setNewTaskOpen(true) }
      else if (key === 'p') { e.preventDefault(); setShowCreateProject(true) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [paletteOpen, newTaskOpen, showCreateProject, openPalette])

  const startGeneral = useCallback(async (description: string, account: string, project: string | undefined, started: string) => {
    try {
      const res = await fetch('/api/cw/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'general', account, project, description }),
      })
      const result = await res.json() as { ok: boolean; error?: string; session?: CWSession }
      if (result.ok && result.session) {
        openSession(result.session)
        refreshAfterAction()
        showToast(started, 'success')
      } else {
        showToast(result.error ?? 'Failed to start session', 'error')
      }
    } catch {
      showToast('Failed to start session', 'error')
    }
  }, [openSession, refreshAfterAction])

  // a skill's session runs on its account, or in its project on the project's account
  const skillSession = useCallback((scope: string, scopeRef: string) => {
    const project = scope === 'project' && projects[scopeRef] ? scopeRef : undefined
    const account = scope === 'account' ? scopeRef : project ? projects[project].account : accounts[0] || 'default'
    return { account, project }
  }, [accounts, projects])

  const handleCreateSkillWithAI = useCallback((scope: string, scopeRef: string, description: string) => {
    const { account, project } = skillSession(scope, scopeRef)
    const targetDir = scope === 'global' ? '~/.claude/skills/'
      : scope === 'account' ? `~/.cw/accounts/${scopeRef}/skills/`
      : `${project ? projects[project].path : '<project>'}/.claude/skills/`

    const initDescription = [
      'Use the skill-creator skill to create a new Claude Code skill.',
      '',
      `The user wants: ${description}`,
      `Target scope: ${scope}${scope !== 'global' ? ` (${scopeRef})` : ''}`,
      `Save location: ${targetDir}`,
      '',
      'Before creating from scratch, search for existing similar skills:',
      '1. Search skills.sh for related skills (WebSearch or WebFetch https://skills.sh/api/search?q=<keywords>)',
      '2. Search GitHub for claude-code skill repos',
      '3. Present what you find — let the user pick a base or start fresh',
      '',
      'Then use skill-creator to build/customize the skill and save it.',
    ].join('\n')

    void startGeneral(initDescription, account, project, 'AI skill creation session started')
  }, [projects, skillSession, startGeneral])

  const handleRunSkill = useCallback((skill: SkillEntry) => {
    const { account, project } = skillSession(skill.scope, skill.scopeRef)
    void startGeneral(`Use the ${skill.name} skill.`, account, project, `Session started with ${skill.name}`)
  }, [skillSession, startGeneral])

  // plugins load in Claude Code only, so the session that writes the skill runs there too
  const handleProposeSkill = useCallback(async (plugin: PluginEntry, text: string, area: string | undefined, account: string) => {
    if (!plugin.project) return false
    try {
      const res = await fetch('/api/cw/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'task',
          project: plugin.project,
          task: proposeTaskName(text),
          description: buildProposeDescription(plugin, text, area),
          account,
          harness: 'claude',
        }),
      })
      const result = await res.json() as { ok: boolean; error?: string; session?: CWSession }
      if (result.ok && result.session) {
        openSession(result.session)
        refreshAfterAction()
        showToast(`Proposing a skill in ${plugin.project}`, 'success')
        return true
      }
      showToast(result.error ?? 'Failed to start session', 'error')
    } catch {
      showToast('Failed to start session', 'error')
    }
    return false
  }, [openSession, refreshAfterAction])

  useEffect(() => {
    if (loading) return
    loadSkills().catch(() => {})
  }, [loading])

  const activeSessions = useMemo(() => spaces.filter(s => s.status === 'active'), [spaces])

  const live = useMemo(
    () => tabs.openTabs.filter(s => s.status === 'active' && s.type !== 'login').map(s => ({ key: sessionKey(s), session: s })),
    [tabs.openTabs],
  )

  const detailShown = !tabs.showList && tabs.openTabs.length > 0
  useEffect(() => {
    const active = detailShown ? tabs.openTabs[tabs.activeTabIndex] : undefined
    activeSessionKey.value = active ? sessionKey(active) : null
  }, [detailShown, tabs.openTabs, tabs.activeTabIndex])

  // the listener outlives renders, so it reads the latest sessions through a ref
  // a started session opens in a tab and the list refreshes, from the start card, New task or a module view
  const handleStarted = (session?: CWSession) => {
    if (session) openSession(session)
    refreshAfterAction()
  }
  const sessionsRef = useRef({ openTabs: tabs.openTabs, spaces, openSession, projects, handleNewTask, handleStarted })
  sessionsRef.current = { openTabs: tabs.openTabs, spaces, openSession, projects, handleNewTask, handleStarted }
  const refreshAfterActionRef = useRef(refreshAfterAction)
  refreshAfterActionRef.current = refreshAfterAction
  useEffect(() => watchSessionStates((key, entry) => {
    if (document.visibilityState === 'visible' && key === activeSessionKey.value) return
    const { openTabs, spaces: all, openSession: open } = sessionsRef.current
    const session = openTabs.find(s => sessionKey(s) === key) ?? all.find(s => sessionKey(s) === key)
    if (!session) return
    notify(`${sessionLabel(session)}: ${stateLabel(entry).toLowerCase()}`, projectOf(session) || session.account, key, () => open(session))
  }), [])

  // new comments on a session's ticket or pull requests, open or not; the click opens its tab and the Updates drawer
  useEffect(() => onUpdateCountsRise((key, count) => {
    if (document.visibilityState === 'visible' && key === activeSessionKey.value) return
    const { openTabs, spaces: all, openSession: open } = sessionsRef.current
    const session = openTabs.find(s => sessionKey(s) === key) ?? all.find(s => sessionKey(s) === key)
    if (!session) return
    notify(`${sessionLabel(session)}: ${count} update${count === 1 ? '' : 's'} on its ticket or pull requests`, projectOf(session) || session.account, `updates:${key}`, () => {
      updatesDrawerFor.value = key
      open(session)
    })
  }), [])

  // an automatic approval, or a check that found something missing, open or not; its row and page read GitHub again
  useEffect(() => watchAutoApproves((key, view) => {
    const { openTabs, spaces: all, openSession: open } = sessionsRef.current
    const session = openTabs.find(s => sessionKey(s) === key) ?? all.find(s => sessionKey(s) === key)
    if (!session) return
    if (view.state === 'approved') void loadReviewState(session, true)
    if (document.visibilityState === 'visible') showToast(`${sessionLabel(session)}: ${settledText(view)}`, view.state === 'approved' ? 'success' : 'info')
    else notify(`${sessionLabel(session)}: ${settledText(view)}`, projectOf(session) || session.account, `auto-approve:${key}`, () => open(session))
  }), [])

  useEffect(() => watchModules(), [])
  const navigateRef = useRef(navigate)
  navigateRef.current = navigate
  useEffect(() => watchModuleNotifications((n) => {
    const name = modules.value.find(m => m.id === n.moduleId)?.displayName ?? n.moduleId
    notify(`${name}: ${n.title}`, n.body ?? '', `module:${n.moduleId}:${n.key}`, () => navigateRef.current(`module:${n.moduleId}`))
  }), [])

  // module views ask for a session tab or their page through these signals; the first value is the initial one
  useEffect(() => {
    let first = true
    return sessionRequest.subscribe((req) => {
      if (first) { first = false; return }
      if (!req) return
      const { spaces: all, openSession: open } = sessionsRef.current
      const session = all.find(s => s.project === req.project && s.sessionDir === req.sessionDir)
      if (session) { open(session); return }
      // a session a module just started is not in the list until CW writes it; the server already knows it
      void fetch(`/api/cw/session/${encodeURIComponent(req.project)}/${encodeURIComponent(req.sessionDir)}`)
        .then(async (res) => {
          if (!res.ok) throw new Error(String(res.status))
          sessionsRef.current.openSession(await res.json() as CWSession)
          refreshAfterActionRef.current()
        })
        .catch(() => showToast('That session is not in the list (yet)', 'error'))
    })
  }, [])
  // a module view's startTask goes the start card's way: started, or New task filled in when it needs a choice
  useEffect(() => {
    let first = true
    return startRequest.subscribe((req) => {
      if (first) { first = false; return }
      if (!req) return
      const all = sessionsRef.current.projects
      void quickStart({ type: 'dev', project: req.project, account: all[req.project]?.account ?? '', value: req.task, projects: all }).then((outcome) => {
        if (outcome.kind === 'started') sessionsRef.current.handleStarted(outcome.session)
        if (outcome.kind !== 'drawer') return
        setStartInput(req.task)
        startProject.value = req.project
        sessionsRef.current.handleNewTask('dev')
      })
    })
  }, [])
  useEffect(() => {
    let first = true
    return pageRequest.subscribe((req) => {
      if (first) { first = false; return }
      if (req) navigateRef.current(`module:${req.moduleId}`)
    })
  }, [])

  const counts = useMemo(() => stateCounts(activeSessions, sessionStates.value), [activeSessions, sessionStates.value])
  useEffect(() => { document.title = docTitle(counts.need) }, [counts.need])

  // every registered project, plus projects that only appear in sessions
  const sidebarProjects = useMemo(() => {
    const accountOf = new Map(Object.entries(projects).map(([name, p]) => [name, p.account]))
    for (const s of spaces) if (projectOf(s) && !accountOf.has(s.project)) accountOf.set(s.project, s.account)
    return Array.from(accountOf, ([name, account]) => ({
      name,
      account: account || 'unassigned',
      count: activeSessions.filter(s => s.project === name).length,
      live: live.filter(l => l.session.project === name).length,
    }))
  }, [projects, spaces, activeSessions, live])

  // picking a project in the sidebar also picks it for the start card
  useEffect(() => {
    if (filters.filterProject) startProject.value = filters.filterProject
  }, [filters.filterProject])

  const projectKeys = useMemo(() => Object.keys(projects), [projects])

  const showProject = useCallback((project: string) => {
    filters.setFilterProject(project)
    navigate('list')
  }, [filters.setFilterProject, navigate])

  const sidebarView: View = detailShown ? 'list' : view
  const pageLabel = view.startsWith('module:')
    ? modules.value.find(m => m.id === view.slice('module:'.length))?.displayName ?? 'Module'
    : NAV.find(n => n.view === view)?.label ?? 'Tasks'

  const paletteCommands = useMemo<PaletteItem[]>(() => [
    { id: 'new-task', label: 'New task', hint: 'N', glyph: '+', run: () => handleNewTask() },
    { id: 'add-project', label: 'Add project', hint: 'P', glyph: 'P', run: () => setShowCreateProject(true) },
    { id: 'voice-start', label: 'Start by voice', hint: 'V', glyph: '◉', run: listenForCommand },
    ...NAV.map(n => ({ id: n.view, label: n.label, hint: n.view === 'list' ? '⌘L' : '', glyph: n.glyph, run: () => navigate(n.view) })),
    ...sidebarModules(modules.value).map(m => ({ id: `module:${m.id}`, label: m.displayName, hint: '', glyph: m.displayName.charAt(0).toUpperCase(), run: () => navigate(`module:${m.id}`) })),
    { id: 'add-module', label: 'Add a module', hint: '', glyph: '+', run: () => { addModuleOpen.value = true } },
    { id: 'appearance', label: 'Toggle appearance', hint: '⌘J', glyph: '◐', run: toggleTheme },
  ], [navigate, modules.value])

  const sidebar = (
    <Sidebar
      view={sidebarView}
      counts={{ list: activeSessions.length, accounts: filters.accountNames.length, prototypes: frameCount }}
      projects={sidebarProjects}
      accounts={filters.accountNames}
      selectedProject={filters.filterProject}
      need={counts.need}
      onNavigate={navigate}
      onSelectProject={selectProject}
      onAddProject={() => { sidebarOpen.value = false; setShowCreateProject(true) }}
      onSearch={openPalette}
    />
  )

  const page = loading ? (
    <div class="py-20 text-center text-ink2">Loading…</div>
  ) : view === 'list' && !hasProjects ? (
    <div style={{ padding: '56px 22px' }}>
      <EmptyState
        icon="i-lucide-folder"
        title="Welcome to Orky"
        description="No projects found in CW. Register a project with 'cw open <project>' or create one with 'cw create' first."
        action={{ label: 'Add project', onClick: () => setShowCreateProject(true) }}
      />
    </div>
  ) : view === 'list' ? (
    <TaskList
      spaces={filters.filteredSpaces}
      allSpaces={spaces}
      matchesFilters={filters.matchesFilters}
      projects={projects}
      accountNames={filters.accountNames}
      filterAccount={filters.filterAccount}
      filterProject={filters.filterProject}
      onFilterProject={filters.setFilterProject}
      filterType={filters.filterType}
      onFilterType={filters.setFilterType}
      harnessNames={filters.harnessNames}
      filterHarness={filters.filterHarness}
      onFilterHarness={filters.setFilterHarness}
      showDone={filters.showDone}
      onShowDone={filters.setShowDone}
      onSelectTask={openSession}
      onMarkDone={requestClose}
      onNewTask={() => handleNewTask()}
      onRefresh={() => fetchData()}
      onStarted={handleStarted}
    />
  ) : view.startsWith('module:') ? (
    <ModuleView key={view} moduleId={view.slice('module:'.length)} cwProject={filters.filterProject} onBack={handleGoToList} />
  ) : view === 'qa' ? (
    <Qa projects={projects} preferred={filters.filterProject ?? undefined} />
  ) : view === 'agents' ? (
    <Agents accounts={filters.accountNames} />
  ) : view === 'memory' ? (
    <Memory project={filters.filterProject} onProject={filters.setFilterProject} />
  ) : view === 'infra' ? (
    <Infra sessions={spaces} onOpenSession={(project, sessionDir) => {
      const session = spaces.find(s => s.project === project && s.sessionDir === sessionDir)
      if (session) openSession(session)
    }} />
  ) : view === 'phone' ? (
    <Phone />
  ) : view === 'prototypes' ? (
    <Prototypes accounts={filters.accountNames} onOpenSession={openSession} onFramesChanged={setFrameCount} />
  ) : view === 'accounts' ? (
    <Accounts
      projects={projects}
      onOpenSession={openSession}
      onAccountsChanged={() => { fetchData() }}
    />
  ) : (
    <Skills
      accounts={filters.accountNames}
      projects={projects}
      onCreateWithAI={handleCreateSkillWithAI}
      onRunSkill={handleRunSkill}
      onProposeSkill={handleProposeSkill}
    />
  )

  return (
    <Shell sidebar={sidebar}>
      <TopBar
        pageLabel={pageLabel}
        tabs={tabs.openTabs}
        activeIndex={tabs.activeTabIndex}
        detailShown={detailShown}
        onPage={() => { if (!tabs.showList) tabs.goToList() }}
        onActivate={tabs.activateTab}
        onClose={tabs.closeTab}
        onNewTask={(type) => { handleGoToList(); handleNewTask(type) }}
        onAccounts={() => navigate('accounts')}
        counts={counts}
        allSessions={activeSessions}
        openTabKeys={tabs.openTabKeys}
        onOpenSession={openSession}
      />
      {!detailShown && page}

      {tabs.openTabs.length > 0 && (
        <div
          class={`flex flex-col${detailShown ? ' page-fill' : ''}`}
          aria-hidden={!detailShown}
          style={detailShown
            ? undefined
            : { position: 'absolute', top: 0, left: 0, right: 0, height: '100vh', visibility: 'hidden', pointerEvents: 'none', zIndex: -1 }}
        >
          <div class="flex-1 min-h-0 relative">
            {tabs.openTabs.map((session, i) => {
              const isActive = i === tabs.activeTabIndex
              const shown = isActive && detailShown
              return (
                <div
                  key={sessionKey(session)}
                  style={{
                    position: 'absolute',
                    top: 0, left: 0, right: 0, bottom: 0,
                    display: 'flex',
                    flexDirection: 'column',
                    visibility: shown ? 'visible' : 'hidden',
                    zIndex: isActive ? 1 : 0,
                    pointerEvents: shown ? 'auto' : 'none',
                  }}
                >
                  <TaskDetail
                    session={session}
                    active={shown}
                    onDone={() => requestClose(session, () => { void tabs.closeTabByKey(sessionKey(session)) })}
                    onOpenMemory={openMemory}
                  />
                </div>
              )
            })}
          </div>
        </div>
      )}

      {newTaskOpen && (
        <NewTask
          projects={projects}
          accounts={filters.accountNames}
          initialAccount={filters.filterAccount ?? (startAccount.value || undefined)}
          initialProject={startProject.value || undefined}
          onClose={closeNewTask}
          onCreated={(session) => {
            setNewTaskOpen(false)
            if (session) openSession(session)
            refreshAfterAction()
          }}
          onOpenAccounts={() => navigate('accounts')}
        />
      )}

      {paletteOpen && (
        <CommandPalette
          openTabs={tabs.openTabs}
          sessions={spaces}
          projects={projectKeys}
          commands={paletteCommands}
          onOpenSession={openSession}
          onSelectProject={showProject}
          onClose={closePalette}
        />
      )}

      <CreateProjectModal
        open={showCreateProject}
        accounts={filters.accountNames}
        onClose={() => setShowCreateProject(false)}
        onCreated={(session) => { setShowCreateProject(false); if (session) openSession(session); refreshAfterAction() }}
      />
      {closeDialog}
      <ConfirmActionHost />
      {hasProjects && (
        <VoiceCommand
          projects={projects}
          accounts={filters.accountNames}
          sessions={spaces}
          onOpenSession={openSession}
          onStarted={handleStarted}
          onOpenDrawer={() => handleNewTask()}
        />
      )}
      {addModuleOpen.value && (
        <AddModule onClose={() => { addModuleOpen.value = false }} onInstalled={(m) => { if (m.view) navigate(`module:${m.id}`) }} />
      )}
    </Shell>
  )
}

render(<App />, document.getElementById('app')!)
