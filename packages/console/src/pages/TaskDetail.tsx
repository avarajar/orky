import { type FunctionComponent, type ComponentChildren } from 'preact'
import { useCallback, useState, useEffect, useRef } from 'preact/hooks'
import { ActionButton, ForgeTerminal, showToast } from '@forge-dev/ui'
import type { CWSession, SessionStateEntry } from '@forge-dev/core'
import { getTypeStyle, harnessLabel, needsYou, projectOf, projectToken, sessionDirOf, sessionKey, sessionLabel, soft, ticketId, ticketLink } from '../config/types.js'
import { sessionStates } from '../hooks/useSessionStates.js'
import { StateAge } from '../components/StateAge.js'
import { StateSticker } from '../components/StateSticker.js'
import { reviewSummary, unpushedCount } from '../config/review.js'
import { copyText, errorText, postJson } from '../config/api.js'
import { EditorButton, GitHubButton, TicketButton } from '../components/TaskLinks.js'
import { useTaskReview } from '../hooks/useTaskReview.js'
import { stackParts, useProjectStack } from '../hooks/useProjectStack.js'
import { warmTone } from '../config/limits.js'
import { recordOutput, metricsFor, formatCost, formatTokens } from '../hooks/useTerminalMetrics.js'
import { brainName, sumPages, useKiokuChain } from '../hooks/useKioku.js'
import { useAutoFocus } from '../hooks/useAutoFocus.js'
import { theme } from '../shell.js'
import { McpChip } from '../components/ClaudeTools.js'
import { loadedMcps, mcpChipState, needsRestart, toggleMcp, toolsUrl, type LoadedMcp, type SessionMcps, type ToolsInfo } from '../config/mcps.js'
import { useSessionMcps } from '../hooks/useSessionMcps.js'
import { VoiceButton } from '../components/VoiceButton.js'
import { AgentRooms } from '../components/AgentRooms.js'
import { SubagentDrawer } from '../components/SubagentDrawer.js'
import { useSubagents } from '../hooks/useSubagents.js'
import { SecondOpinion } from '../components/SecondOpinion.js'
import { PullRequests } from '../components/PullRequests.js'
import { Side } from '../components/Side.js'
import { UpdatesDrawer, UpdatesFigure, UpdatesSummary, useUpdatesShortcut } from '../components/SessionUpdates.js'
import { useSessionUpdates } from '../hooks/useSessionUpdates.js'
import { figureTone } from '../config/updates.js'


interface TaskDetailProps {
  session: CWSession
  active: boolean
  onDone: () => void | Promise<void>
  onOpenMemory?: (project: string) => void
}

// warms from 60 %, red at the 80 % compaction point; until then it draws in the project's hue
const contextTone = (pct: number, cool: string): string => {
  const tone = warmTone(pct, 60, 80)
  return tone === '--run' ? cool : `var(${tone})`
}

// the context ring, with a tick at 80 %
const RING = { size: 64, stroke: 7, radius: 28 }
const ContextRing: FunctionComponent<{ pct: number | null; hue: string }> = ({ pct, hue }) => {
  const { size, stroke, radius } = RING
  const c = size / 2
  const circ = 2 * Math.PI * radius
  const value = pct == null ? 0 : Math.max(0, Math.min(100, pct))
  const angle = (0.8 * 360 - 90) * Math.PI / 180
  const tick = (r: number) => [c + r * Math.cos(angle), c + r * Math.sin(angle)]
  const [x1, y1] = tick(radius - stroke / 2 - 1)
  const [x2, y2] = tick(radius + stroke / 2 + 1)
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={pct == null ? 'Context unknown' : `Context ${Math.round(value)} percent used`}>
      <circle cx={c} cy={c} r={radius} fill="none" stroke="var(--well)" stroke-width={stroke} />
      {pct != null && (
        <circle
          cx={c} cy={c} r={radius} fill="none" stroke={contextTone(value, hue)} stroke-width={stroke} stroke-linecap="round"
          stroke-dasharray={`${(value / 100) * circ} ${circ}`} transform={`rotate(-90 ${c} ${c})`}
          style={{ transition: 'stroke-dasharray .6s var(--ease)' }}
        />
      )}
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--state-err)" stroke-width="2" />
    </svg>
  )
}

const Fig: FunctionComponent<{ label: string; title?: string; empty?: boolean; unit?: string; bar?: ComponentChildren; children: ComponentChildren }> = ({ label, title, empty, unit, bar, children }) => (
  <div class="flex flex-col" title={title} style={{ gap: '4px', minWidth: 0 }}>
    <div class="mono num" style={{ font: `400 22px/1 var(--mono)`, letterSpacing: '-0.02em', color: empty ? 'var(--ink-4)' : 'var(--ink)' }}>
      {children}{!empty && unit && <small style={{ fontSize: '13px', color: 'var(--ink-3)' }}>{unit}</small>}
    </div>
    {bar}
    <div style={{ fontSize: '12px', color: 'var(--ink-3)' }}>{label}</div>
  </div>
)

// additions against deletions as one bar
const DiffBar: FunctionComponent<{ insertions: number; deletions: number }> = ({ insertions, deletions }) => {
  const total = insertions + deletions
  const add = total > 0 ? (insertions / total) * 100 : 0
  return (
    <span class="flex overflow-hidden" style={{ height: '6px', borderRadius: '99px', background: 'var(--well)' }} aria-hidden="true">
      <span style={{ width: `${add}%`, background: 'var(--green)' }} />
      <span style={{ width: total > 0 ? `${100 - add}%` : 0, background: 'var(--state-err)' }} />
    </span>
  )
}

const StateLine: FunctionComponent<{ entry: SessionStateEntry }> = ({ entry }) => (
  <div class="sticker-host flex items-center" style={{ gap: '10px' }}>
    <StateSticker entry={entry} large />
    {needsYou(entry) && <span class="mono" style={{ fontSize: '12px', color: 'var(--ink-3)' }}>for <StateAge entry={entry} /></span>}
  </div>
)

// one titled block of the side panel
const Fact: FunctionComponent<{ label: string; children: ComponentChildren }> = ({ label, children }) => (
  <div class="flex items-baseline" style={{ gap: '12px', fontSize: '12.5px', padding: '3px 0' }}>
    <span style={{ color: 'var(--ink-3)', width: '64px', flexShrink: 0 }}>{label}</span>
    <span class="min-w-0 flex-1" style={{ color: 'var(--ink)', overflowWrap: 'anywhere' }}>{children}</span>
  </div>
)

// splits a k or M suffix off formatTokens, so it reads as a unit
const tokenParts = (n: number): [string, string | undefined] => {
  const text = formatTokens(n)
  const m = /^(.*?)([kM])$/.exec(text)
  return m ? [m[1], m[2]] : [text, undefined]
}

const RememberForm: FunctionComponent<{ value: string; onChange: (value: string) => void; onSend: () => void; onCancel: () => void }> = ({ value, onChange, onSend, onCancel }) => {
  const ref = useAutoFocus<HTMLInputElement>()
  return (
    <form class="flex items-center" style={{ gap: '6px', marginTop: '6px' }} onSubmit={(e) => { e.preventDefault(); onSend() }}>
      <input
        ref={ref}
        type="text"
        class="field flex-1"
        style={{ height: '28px', fontSize: '12.5px' }}
        value={value}
        maxLength={500}
        placeholder="Payments retry at most three times"
        onInput={(e) => onChange((e.target as HTMLInputElement).value)}
        onKeyDown={(e) => { if (e.key === 'Escape') onCancel() }}
      />
      <ActionButton label="Send" variant="primary" size="sm" disabled={!value.trim()} onClick={onSend} />
    </form>
  )
}

// the brains this session loads, in the order kioku chains them; Remember asks the agent to save a note
const MemoryPanel: FunctionComponent<{ session: CWSession; onOpen?: (project: string) => void }> = ({ session, onOpen }) => {
  const project = projectOf(session)
  const chain = useKiokuChain(project)
  const [note, setNote] = useState<string | null>(null)
  if (chain.length === 0) return null
  // kioku's plugin, and so its skill, exists only for Claude Code
  const canRemember = session.harness === 'claude' && session.status === 'active'
  const remember = async () => {
    if (!note?.trim()) return
    try {
      await postJson('/api/kioku/remember', { project, sessionDir: sessionDirOf(session), text: note })
      showToast('Sent to the agent to remember', 'success')
      setNote(null)
    } catch (err) {
      showToast(errorText(err), 'error')
    }
  }
  const link = canRemember && note === null && (
    <button type="button" class="cursor-pointer hover:text-ink" style={{ border: 0, background: 'none', padding: 0, fontSize: '12.5px', fontWeight: 500, color: 'var(--ink-2)', textDecoration: 'underline', textUnderlineOffset: '2px' }} onClick={() => setNote('')}>Remember…</button>
  )
  return (
    <Side title="Memory" aside={link || <span style={{ fontWeight: 400, color: 'var(--ink-3)' }}>{sumPages(chain)} pages</span>}>
      {note !== null && <RememberForm value={note} onChange={setNote} onSend={remember} onCancel={() => setNote(null)} />}
      <div class="flex items-center flex-wrap" style={{ gap: '4px', marginTop: note !== null ? '8px' : 0 }}>
        {chain.map((b, i) => (
          <span key={b.key} class="inline-flex items-center" style={{ gap: '4px' }}>
            {i > 0 && <span style={{ color: 'var(--ink-3)', fontSize: '11px' }}>→</span>}
            <button
              type="button"
              class="cursor-pointer hover:text-ink"
              style={{ padding: '2px 9px', borderRadius: '99px', fontSize: '12px', fontWeight: 500, border: 0, background: 'var(--elev)', color: 'var(--ink-2)' }}
              title={`${b.tier ?? 'brain'} · ${b.pages} pages`}
              onClick={() => onOpen?.(project)}
            >{brainName(b)}</button>
          </span>
        ))}
      </div>
    </Side>
  )
}

const Chips: FunctionComponent<{ items: Array<{ name: string; title?: string; muted?: boolean }>; empty: string }> = ({ items, empty }) => (
  <div class="flex flex-wrap" style={{ gap: '5px' }}>
    {items.length === 0 && <span style={{ fontSize: '12px', color: 'var(--ink-3)' }}>{empty}</span>}
    {items.map(i => (
      <span key={i.name} title={i.title} style={{ padding: '2px 8px', borderRadius: '99px', fontSize: '11.5px', fontWeight: 500, background: 'var(--elev)', color: 'var(--ink-2)', opacity: i.muted ? 0.55 : 1 }}>{i.name}</span>
    ))}
  </div>
)

// one session's MCPs as switches; a live terminal keeps the list it started with until it restarts
const McpSwitches: FunctionComponent<{ mcps: LoadedMcp[]; state: SessionMcps; onChange: (disabled: string[]) => void; onRestart: () => void }> = ({ mcps, state, onChange, onRestart }) => (
  <div class="flex flex-col" style={{ gap: '8px' }}>
    <div class="flex flex-wrap" style={{ gap: '5px' }}>
      {mcps.map(m => {
        const { on, pending } = mcpChipState(m.prefix, state.disabledMcps, state.launched)
        const pendingNote = pending ? ` · ${pending === 'on' ? 'turns on' : 'turns off'} after a restart` : ''
        const title = `${m.title} · ${on ? 'on' : 'off'} for this session${pendingNote} · click to turn it ${on ? 'off' : 'on'}`
        return <McpChip key={m.prefix} mcp={m} off={!on} pending={pending !== null} title={title} onClick={() => onChange(toggleMcp(state.disabledMcps, m.prefix))} />
      })}
    </div>
    {needsRestart(state.disabledMcps, state.launched) && (
      <div class="flex items-center flex-wrap" style={{ gap: '8px', fontSize: '12px', color: 'var(--ink-3)' }}>
        <span>Claude Code reads MCPs when it starts.</span>
        <ActionButton label="Restart to apply" variant="secondary" size="sm" onClick={onRestart} />
      </div>
    )}
  </div>
)

export const TaskDetail: FunctionComponent<TaskDetailProps> = ({ session, active, onDone, onOpenMemory }) => {
  const [branch, setBranch] = useState<string>('')
  const [ptyExited, setPtyExited] = useState(false)
  const [connected, setConnected] = useState(false)
  const pasteRef = useRef<((text: string) => void) | null>(null)
  const [wsKey, setWsKey] = useState(0)
  const [tools, setTools] = useState<ToolsInfo | null>(null)
  const [toolsLoading, setToolsLoading] = useState(true)

  const key = sessionKey(session)
  const sessionDir = sessionDirOf(session)
  const reviewed = session.type === 'task' || session.type === 'review'
  const review = useTaskReview(session, { poll: active && session.type === 'task', first: active })
  const isLogin = session.type === 'login'
  const stack = stackParts(useProjectStack(isLogin ? '' : projectOf(session)))
  const metrics = metricsFor(key).value
  // Claude Code sessions report their subagents through the hooks Forge gives them; other harnesses have none
  const isClaude = !isLogin && (session.harness ?? 'claude') === 'claude'
  const showRooms = isClaude
  const subagents = useSubagents(session.project, sessionDir, showRooms && active)
  const [openAgent, setOpenAgent] = useState<string | null>(null)
  const openedAgent = openAgent ? subagents?.agents.find(a => a.id === openAgent) ?? null : null
  // comments on the ticket, page and pull requests; the header figure and the panel line open the drawer
  const updates = useSessionUpdates(session.project, sessionDir, active && !isLogin)
  const [updatesOpen, setUpdatesOpen] = useState(false)
  const openUpdates = useCallback(() => setUpdatesOpen(true), [])
  const closeUpdates = useCallback(() => setUpdatesOpen(false), [])
  useUpdatesShortcut(active && !isLogin && (updates.view?.sources.length ?? 0) > 0, openUpdates)
  const updatesUp = figureTone(updates.view) !== 'quiet'

  // Branch-style task names become sessionDirs like `task-task/form-header`; encode so the slash stays in one segment
  const projectEnc = encodeURIComponent(session.project)
  const sessionDirEnc = encodeURIComponent(sessionDir)

  const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  const wsUrl = `${wsProto}//${window.location.host}/ws/terminal/${projectEnc}/${sessionDirEnc}?k=${wsKey}`

  useEffect(() => {
    if (isLogin) return
    let cancelled = false
    setToolsLoading(true)
    fetch(toolsUrl(session.project, session.account))
      .then(r => r.json() as Promise<ToolsInfo>)
      .catch(() => null)
      .then((toolsInfo) => {
        if (cancelled) return
        setTools(toolsInfo)
        setToolsLoading(false)
      })
    fetch(`/api/cw/git/branch/${projectEnc}/${sessionDirEnc}`)
      .then(r => r.json() as Promise<{ branch: string }>)
      .catch(() => null)
      .then((branchInfo) => {
        if (!cancelled) setBranch(branchInfo?.branch || session.task || session.pr || '')
      })
    return () => { cancelled = true }
  }, [key])

  const handleRestart = () => {
    setPtyExited(false)
    setWsKey(k => k + 1)
  }

  const sessionMcps = useSessionMcps(session.project, sessionDir, isClaude, connected)
  const saveSessionMcps = (disabled: string[]) => { sessionMcps.save(disabled).catch(err => showToast(errorText(err), 'error')) }
  // the relaunch resumes the same conversation with the saved list
  const restartForMcps = async () => {
    if (entry?.state === 'working' && !confirm('Claude is working. Restarting stops this turn. Restart now?')) return
    try {
      await postJson('/api/cw/terminal/kill', { project: session.project, sessionDir })
      handleRestart()
    } catch (err) {
      showToast(errorText(err), 'error')
    }
  }

  const mcpList = tools ? loadedMcps(tools) : []
  const pluginList = tools?.plugins ?? []
  const state = review?.state ?? null
  const shownBranch = state?.branch ?? branch
  const changes = !review ? 'Checking changes…' : review.error !== null ? 'Changes unknown' : reviewSummary(review.state)

  const entry = sessionStates.value[key]
  const ticket = ticketLink(session)
  const model = session.provider && session.provider !== 'native' ? null : session.model
  const where = [harnessLabel(session), model, session.account].filter(Boolean).join(' · ')
  const pr = state?.pr.status === 'found' ? `PR #${state.pr.number}` : null
  const diff = state?.diff && state.diff.files > 0 ? state.diff : null
  const tokens = metrics?.tokens != null ? tokenParts(metrics.tokens) : null
  const hueToken = projectToken(projectOf(session) || session.project)
  const hue = `var(${hueToken})`
  const type = getTypeStyle(session.type)

  return (
    <div class="dt h-full min-w-0" style={{ display: 'grid', gridTemplateColumns: isLogin ? 'minmax(0,1fr)' : `minmax(0,1fr) ${showRooms ? 380 : 300}px` }}>
      <div class="relative flex flex-col min-w-0 min-h-0" style={{ padding: '0 32px' }}>
        <span aria-hidden="true" class="absolute pointer-events-none" style={{ left: 0, top: 0, width: '640px', maxWidth: '100%', height: '300px', background: `radial-gradient(60% 70% at 0% 0%, ${soft(hueToken, 22)}, transparent 70%)` }} />
        <div class="relative flex items-center flex-wrap shrink-0" style={{ padding: '22px 0 18px', gap: '16px 32px' }}>
          <div class="min-w-0" style={{ flex: '1 1 320px' }}>
            {entry && <StateLine entry={entry} />}
            <h1 style={{ font: '700 32px/1.1 var(--serif)', letterSpacing: '-0.03em', margin: '8px 0 10px', overflowWrap: 'anywhere' }}>{sessionLabel(session)}</h1>
            <div class="flex flex-wrap items-center" style={{ gap: '6px 14px', fontSize: '12.5px', color: 'var(--ink-3)' }}>
              <span class="tchip" style={type.vars}><span class={type.icon} aria-hidden="true" />{type.label}</span>
              {ticket && <span class="mono" style={{ color: 'var(--ink-2)' }}>{ticketId(session) ?? ticket.label}</span>}
              {shownBranch && <button type="button" class="mono cursor-pointer hover:text-ink" style={{ border: 0, background: 'none', padding: 0, color: 'var(--ink-2)', fontSize: 'inherit' }} title="Copy branch name" onClick={() => copyText(shownBranch, 'Branch')}>{shownBranch}</button>}
              {pr && <span class="mono" style={{ color: 'var(--ink-2)' }}>{pr}</span>}
              <span>{where}</span>
              {projectOf(session) && (
                <span class="inline-flex items-center" style={{ gap: '6px' }}>
                  <span aria-hidden="true" style={{ width: '3px', height: '12px', borderRadius: '2px', background: hue }} />{projectOf(session)}
                </span>
              )}
            </div>
          </div>
          {!isLogin && (
            <div class="flex items-center shrink-0" style={{ gap: '24px' }}>
              <div class="flex items-center" style={{ gap: '10px' }} title="Read from the harness status line">
                <ContextRing pct={metrics?.context ?? null} hue={hue} />
                <div class="flex flex-col" style={{ gap: '4px', minWidth: 0 }}>
                  <div class="num" style={{ font: '600 32px/1 var(--serif)', letterSpacing: '-0.03em', color: metrics?.context == null ? 'var(--ink-4)' : 'var(--ink)' }}>
                    {metrics?.context != null ? Math.round(metrics.context) : '—'}
                    {metrics?.context != null && <small style={{ fontSize: '16px', color: 'var(--ink-3)' }}>%</small>}
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--ink-3)' }}>Context · compacts at 80</div>
                  {metrics?.context != null && (
                    <div class="mono" style={{ fontSize: '11.5px', color: contextTone(metrics.context, 'var(--ink-2)') }}>
                      {metrics.context >= 80 ? 'Compacting soon' : `${Math.round(80 - metrics.context)} % until it compacts`}
                    </div>
                  )}
                </div>
              </div>
              <Fig label="Tokens" empty={!tokens} unit={tokens?.[1]}>{tokens ? tokens[0] : '—'}</Fig>
              <Fig label="Cost" empty={metrics?.cost == null}>{metrics?.cost != null ? formatCost(metrics.cost) : '—'}</Fig>
              {reviewed && (
                <Fig label="Diff" empty={!diff} title={changes} bar={diff ? <DiffBar insertions={diff.insertions} deletions={diff.deletions} /> : undefined}>
                  {diff ? `+${diff.insertions} −${diff.deletions}` : '—'}
                </Fig>
              )}
              <UpdatesFigure view={updates.view} open={updatesOpen} onOpen={openUpdates} />
            </div>
          )}
        </div>

        <div
          class="task-terminal relative flex-1 min-h-0"
          style={{ margin: '0 0 24px', minHeight: '280px', borderRadius: 'var(--r-lg)', overflow: 'hidden', background: 'var(--term)', boxShadow: `0 0 0 1px var(--hair-2), 0 30px 60px -40px ${soft(hueToken, 60)}` }}
        >
          <div class="absolute inset-0 flex flex-col">
            <div class="flex items-center shrink-0" style={{ gap: '7px', padding: '8px 12px 8px 16px', borderBottom: '1px solid var(--hair)' }}>
              <span class="mono truncate" style={{ fontSize: '11px', color: 'var(--term-chrome)' }}>
                {shownBranch || sessionLabel(session)} — {session.harness ?? 'claude'}
              </span>
              <span class="flex-1" />
              {ptyExited && <ActionButton label="Restart" variant="secondary" size="sm" onClick={handleRestart} />}
              {!isLogin && <VoiceButton active={active} disabled={!connected} onText={(text) => pasteRef.current?.(text)} />}
              <span class="mono" style={{ fontSize: '11px', color: connected ? 'var(--state-work)' : 'var(--term-chrome)' }}>{connected ? 'connected' : ptyExited ? 'exited' : 'offline'}</span>
            </div>
            <div class="relative flex-1 min-h-0" style={{ padding: '12px 6px 6px 14px' }}>
              <ForgeTerminal
                wsUrl={wsUrl}
                theme={theme.value}
                focused={active}
                pasteRef={pasteRef}
                onOutput={(data) => recordOutput(key, data)}
                onExit={() => setPtyExited(true)}
                onGiveUp={() => setPtyExited(true)}
                onConnectionChange={setConnected}
              />
              {!connected && !ptyExited && (
                <div class="absolute inset-0 grid place-items-center pointer-events-none" style={{ background: 'rgba(0,0,0,.35)' }}>
                  <span style={{ fontSize: '13px', color: 'rgba(255,255,255,.7)' }}>Connecting…</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {!isLogin && (
        <aside class="dside flex flex-col min-h-0" style={{ borderLeft: '1px solid var(--hair)', padding: '20px', gap: '24px', overflow: 'auto' }}>
          {updatesUp && <UpdatesSummary view={updates.view} onOpen={openUpdates} />}
          {updatesOpen && <UpdatesDrawer updates={updates} subtitle={ticketId(session) ?? sessionLabel(session)} onClose={closeUpdates} />}
          {showRooms && (
            <AgentRooms view={subagents} mainState={entry?.state} mainSince={entry?.since} title={sessionLabel(session)} onOpen={(a) => setOpenAgent(a.id)} />
          )}
          {openedAgent && <SubagentDrawer project={session.project} sessionDir={sessionDir} agent={openedAgent} onClose={() => setOpenAgent(null)} />}
          <Side title="Links">
            <div class="flex flex-wrap" style={{ gap: '7px' }}>
              <TicketButton session={session} />
              <GitHubButton entry={review} />
              <EditorButton session={session} entry={review} />
            </div>
          </Side>

          {!updatesUp && <UpdatesSummary view={updates.view} onOpen={openUpdates} />}

          {state && state.prs.length > 0 && (
            <Side title={state.prs.length > 1 ? `Pull requests · ${state.prs.length}` : 'Pull request'}>
              <PullRequests prs={state.prs} />
            </Side>
          )}

          <Side title="Session facts">
            <Fact label="Changes"><span class="mono" style={{ fontSize: '12px' }}>{changes}</span></Fact>
            {state?.base && <Fact label="Base"><span class="mono" style={{ fontSize: '12px' }}>{state.base}</span></Fact>}
            {reviewed && state && <Fact label="Commits">{state.commits ?? '—'}{unpushedCount(state) > 0 ? ` · ${unpushedCount(state)} unpushed` : ''}</Fact>}
            <Fact label="Sessions">{session.opens}</Fact>
            <div style={{ marginTop: '10px' }}>
              <div style={{ fontSize: '12px', color: 'var(--ink-3)', marginBottom: '5px' }}>{toolsLoading ? 'MCP' : `MCP · ${mcpList.length}`}</div>
              {isClaude && sessionMcps.mcps && mcpList.length > 0 ? (
                <McpSwitches mcps={mcpList} state={sessionMcps.mcps} onChange={saveSessionMcps} onRestart={restartForMcps} />
              ) : (
                <Chips
                  empty={toolsLoading ? 'Reading what Claude Code loads…' : 'No MCP servers'}
                  items={mcpList.map(m => {
                    const off = session.disabledMcps?.includes(m.prefix) ?? false
                    return { name: m.name, muted: off, title: `${m.title}${off ? ' · off for this session' : ''}` }
                  })}
                />
              )}
            </div>
            {(toolsLoading || pluginList.length > 0) && (
              <div style={{ marginTop: '10px' }}>
                <div style={{ fontSize: '12px', color: 'var(--ink-3)', marginBottom: '5px' }}>{toolsLoading ? 'Plugins' : `Plugins · ${pluginList.length}`}</div>
                <Chips empty="Reading…" items={pluginList.map(p => ({ name: p.name, muted: !p.enabled, title: `${p.enabled ? 'enabled' : 'disabled'} · ${p.marketplace}${p.hasMcp ? ` · MCP ${p.mcpName ?? ''}` : ''}` }))} />
              </div>
            )}
            {stack.length > 0 && (
              <div style={{ marginTop: '10px' }}>
                <div style={{ fontSize: '12px', color: 'var(--ink-3)', marginBottom: '5px' }}>Stack</div>
                <Chips empty="Nothing detected" items={stack.map(name => ({ name }))} />
              </div>
            )}
          </Side>

          <MemoryPanel session={session} onOpen={onOpenMemory} />

          <span class="flex-1" />
          <div class="flex flex-col" style={{ gap: '8px' }}>
            {session.type === 'task' && session.status === 'active' && <SecondOpinion session={session} prs={state?.prs ?? []} />}
            {session.status === 'active' && <ActionButton label="Mark done" variant="primary" block onClick={onDone} />}
          </div>
        </aside>
      )}
    </div>
  )
}
