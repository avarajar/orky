import { type FunctionComponent } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { signal } from '@preact/signals'
import { ActionButton, showToast } from '@forge-dev/ui'
import type { CWSession } from '@forge-dev/core'
import { findCell, getHarnessStyle, getTypeStyle, projectOf, quickLabel, sessionLabel, sessionTypeOf, soft } from '../config/types.js'
import { modelApplies, pickHarness, pickModel } from '../config/models.js'
import { startDefaults } from '../hooks/useModels.js'
import { isTypingTarget } from '../config/lane.js'
import { errorText, postJson, requestJson } from '../config/api.js'
import { findExisting, misheard, missingFor, parseVoiceCommand, ticketPrefixesOf, withClipboard, type VoiceCommand as Command } from '../config/voiceCommand.js'
import { behindModal, useDictation, useRightOption } from '../hooks/useDictation.js'
import { harnesses, missingTicketToken } from '../hooks/useHarnesses.js'
import { disabledMcpsFor, loadMcpDefaults, mcpDefaults } from '../config/mcps.js'
import { setStartInput, startAccount, startProject, typeOverride } from '../state/startTask.js'
import { harnessUnavailableReason } from './HarnessPicker.js'
import { VoiceSetup } from './VoiceButton.js'
import { Key } from './Key.js'
import { announceSessionEnv, type StartedEnv } from '../hooks/useInfra.js'
import type { ProjectMap } from './StartCard.js'

// the top bar's microphone and ⌘K ask through this: each bump starts or stops listening
const listenRequest = signal(0)
export const listenForCommand = () => { listenRequest.value++ }

// long enough to read the card and press Esc, short enough to feel hands-free
const COUNTDOWN_S = 3
const RED = '#ff453a'

interface Plan {
  body: Record<string, unknown>
  account: string
  harness: string
  problems: string[]
}

// what /api/cw/start gets, and anything that keeps it from starting on its own
function planFor(c: Command, projects: ProjectMap, accounts: string[]): Plan {
  const response = harnesses.value
  const doctor = response?.available ? response.doctor : null
  const project = c.project && projects[c.project] ? c.project : undefined
  const said = c.account && accounts.includes(c.account) ? c.account : undefined
  const account = c.type === 'general'
    ? said || (project ? projects[project].account : '') || startAccount.value || accounts[0] || ''
    : said || (project ? projects[project].account : '')
  const harness = c.harness ?? pickHarness(c.type, project, account, projects, doctor, startDefaults.value)
  const model = modelApplies(c.type, harness) ? c.model ?? (pickModel(c.type, harness, startDefaults.value) || undefined) : undefined
  const problems: string[] = missingFor(c).map(m => m === 'project' ? 'Which project? Say “en <project>”.'
    : m === 'task' ? 'What should it work on? Say a ticket, a PR or “para <what>”.'
    : 'A loop needs its prompt and interval: open it in New task.')
  if (c.clipboard) problems.push('The clipboard could not be read.')
  if (c.type === 'general' && !account) problems.push('No account to run it on.')
  const cell = doctor ? findCell(doctor, account, harness) : undefined
  const blocked = doctor ? harnessUnavailableReason(harness, cell, c.type === 'loop') : null
  if (blocked) problems.push(`${getHarnessStyle(harness).label}: ${blocked}`)
  if (cell?.status === 'not_logged_in') problems.push(`${account} is not logged in to ${getHarnessStyle(harness).label}.`)
  if (c.type === 'dev' && c.task && missingTicketToken(response, harness, c.task)) problems.push(`${getHarnessStyle(harness).label} cannot read that ticket here: open it in New task.`)

  const shared = {
    account: account || undefined,
    harness: doctor || c.harness ? harness : undefined,
    skipPermissions: c.skipPermissions || undefined,
    model,
  }
  const body = c.type === 'general'
    ? { type: 'general', project, ...shared }
    : { type: c.type, project, task: c.task, description: c.description, ...shared }
  return { body, account, harness, problems }
}

interface VoiceCommandProps {
  projects: ProjectMap
  accounts: string[]
  // every session, so a command that names a running one opens it instead of starting it again
  sessions: CWSession[]
  onOpenSession: (session: CWSession) => void
  onStarted: (session?: CWSession) => void
  onOpenDrawer: () => void
}

// Start a session by voice: ⇧ + right ⌥ (hold or tap) or V, say it, and a card shows what was
// understood; it starts on its own after a short countdown unless Esc stops it.
export const VoiceCommand: FunctionComponent<VoiceCommandProps> = ({ projects, accounts, sessions, onOpenSession, onStarted, onOpenDrawer }) => {
  const [command, setCommand] = useState<Command | null>(null)
  const [left, setLeft] = useState<number | null>(null)
  const [launching, setLaunching] = useState(false)
  // Start new on the card sets this, for a command that matched a running session by mistake
  const [forceNew, setForceNew] = useState(false)
  useEffect(() => { void loadMcpDefaults() }, [])
  const known = useRef({ projects, accounts, sessions })
  known.current = { projects, accounts, sessions }

  const heard = async (text: string) => {
    const k = known.current
    let c = parseVoiceCommand(text, { projects: Object.keys(k.projects), accounts: k.accounts, ticketPrefixes: ticketPrefixesOf(k.sessions) })
    if (c.clipboard) {
      try { c = withClipboard(c, await navigator.clipboard.readText()) } catch { /* the card says it could not */ }
    }
    setForceNew(false)
    setCommand(c)
  }
  const dictation = useDictation((text) => { void heard(text) })
  const { phase, phaseRef, start, stop } = dictation
  const toggle = () => {
    if (phaseRef.current === 'idle') { setCommand(null); void start() } else stop()
  }

  useRightOption(true, { accepts: (e) => e.shiftKey, phaseRef, start: () => { setCommand(null); void start() }, stop })

  // V toggles listening from anywhere but a field, a terminal or a dialog
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'v' || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return
      if (isTypingTarget(e.target) || behindModal(null)) return
      e.preventDefault()
      toggle()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const firstRequest = useRef(listenRequest.value)
  useEffect(() => {
    if (listenRequest.value !== firstRequest.current) toggle()
  }, [listenRequest.value])

  const existing = command && !forceNew ? findExisting(command, sessions) : undefined
  const plan = command ? planFor(command, projects, accounts) : null
  if (plan && command?.resume && !existing) plan.problems = ['No open session matches. Say its project, ticket or a word of its name.']
  const ready = !!existing || (!!plan && plan.problems.length === 0)

  const dismiss = () => { setCommand(null); setLeft(null) }

  const launch = async () => {
    if (!command || !plan || !ready || launching) return
    setLeft(null)
    if (existing) { dismiss(); onOpenSession(existing); return }
    setLaunching(true)
    try {
      // only Claude Code takes a list of MCPs to leave out
      const disabledMcps = plan.harness === 'claude'
        ? await disabledMcpsFor(plan.body.project as string | undefined, plan.account, command.mcps ?? 'defaults')
        : []
      const body = disabledMcps.length ? { ...plan.body, disabledMcps } : plan.body
      const result = await postJson<{ ok: boolean; error?: string; session?: CWSession; env?: StartedEnv }>('/api/cw/start', body)
      announceSessionEnv(result.env, showToast)
      if (!result.ok) throw new Error(result.error ?? 'Failed to start')

      showToast(command.type === 'general' ? 'Session started' : command.type === 'review' ? 'Review started' : 'Task started', 'success')
      dismiss()
      onStarted(result.session)
    } catch (err) {
      // started meanwhile (or missed in the list): open the running one instead
      const running = /already exists/i.test(errorText(err))
        ? findExisting(command, await requestJson<CWSession[]>('GET', '/api/cw/spaces').catch(() => []))
        : undefined
      if (running) { dismiss(); onOpenSession(running) } else showToast(errorText(err), 'error')
      setLeft(null)
    } finally {
      setLaunching(false)
    }
  }
  const launchRef = useRef(launch)
  launchRef.current = launch

  // the hand-off: a card that can start fills the start card and opens New task instead
  const edit = () => {
    if (!command) return
    setStartInput(command.task ?? '')
    typeOverride.value = command.type
    if (command.project) startProject.value = command.project
    if (plan?.account) startAccount.value = plan.account
    dismiss()
    onOpenDrawer()
  }

  // a new command that can start counts down; one with problems waits
  useEffect(() => { setLeft(ready ? COUNTDOWN_S : null) }, [command, forceNew])
  useEffect(() => {
    if (left === null) return
    if (left <= 0) { void launchRef.current(); return }
    const timer = setTimeout(() => setLeft(l => l === null ? null : l - 1), 1000)
    return () => clearTimeout(timer)
  }, [left])

  // Enter starts now, Esc drops the card; taken before a focused terminal sees them
  useEffect(() => {
    if (!command) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); dismiss() }
      else if (e.key === 'Enter' && ready && !e.isComposing) { e.preventDefault(); e.stopPropagation(); void launchRef.current() }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [command, ready])

  if (dictation.setupOpen) return <VoiceSetup onClose={dictation.closeSetup} />
  if (phase === 'idle' && !command) return null

  const listening = phase === 'opening' || phase === 'recording'
  return (
    <div
      role="dialog"
      aria-label="Voice start"
      aria-live="polite"
      class="fixed"
      style={{
        left: '50%', bottom: '28px', transform: 'translateX(-50%)', zIndex: 60,
        width: 'min(560px, calc(100vw - 32px))', padding: '14px 16px',
        background: 'var(--card)', color: 'var(--ink)', border: '1px solid var(--hair-2)',
        borderRadius: 'var(--r-md)', boxShadow: '0 18px 48px rgba(0,0,0,.28)',
      }}
    >
      {listening || phase === 'transcribing' ? (
        <div class="flex items-center" style={{ gap: '10px', fontSize: '13px' }}>
          <span
            class={phase === 'recording' ? 'i-lucide-mic' : 'i-lucide-loader-2 animate-spin'}
            style={{ width: '16px', height: '16px', color: phase === 'recording' ? RED : 'var(--ink-3)' }}
          />
          <span class="flex-1">
            {phase === 'transcribing' ? 'Transcribing…' : 'Listening — say what to start, e.g. “una sesión general en orky saltando permisos”'}
          </span>
          {phase === 'recording' && <span class="mono" style={{ fontSize: '11px', color: RED }}>{dictation.seconds}s</span>}
          {phase === 'recording' && <span style={{ fontSize: '11.5px', color: 'var(--ink-3)' }}>release ⇧⌥ or <Key>V</Key> · <Key>Esc</Key></span>}
        </div>
      ) : command && plan && (
        <>
          <p style={{ margin: '0 0 10px', fontSize: '12.5px', color: 'var(--ink-3)', fontStyle: 'italic' }}>“{command.transcript.trim()}”</p>
          {existing ? (
            <div class="flex items-center flex-wrap" style={{ gap: '6px', fontSize: '13px' }}>
              <span class="tchip" style={getTypeStyle(existing.type).vars}><span class={getTypeStyle(existing.type).icon} aria-hidden="true" />Already running</span>
              <b style={{ fontWeight: 600 }}>{sessionLabel(existing)}</b>
              {projectOf(existing) && <span style={{ color: 'var(--ink-3)' }}>· {projectOf(existing)}</span>}
              {misheard(command, existing) && (
                <span style={{ fontSize: '12px', color: 'var(--state-wait)' }}>heard {misheard(command, existing)}, the closest one running</span>
              )}
            </div>
          ) : <Understood command={command} plan={plan} />}
          {!existing && plan.problems.length > 0 && (
            <ul style={{ margin: '10px 0 0', padding: 0, listStyle: 'none', display: 'grid', gap: '4px', fontSize: '12.5px', color: 'var(--ink-2)' }}>
              {plan.problems.map(p => (
                <li key={p} class="flex items-center" style={{ gap: '6px' }}>
                  <span class="i-lucide-circle-alert" style={{ width: '13px', height: '13px', color: 'var(--state-wait)' }} />{p}
                </li>
              ))}
            </ul>
          )}
          <div class="flex items-center flex-wrap" style={{ gap: '8px', marginTop: '12px' }}>
            <span class="flex-1" style={{ fontSize: '12px', color: 'var(--ink-3)' }}>
              {ready ? (left !== null ? <>{existing ? 'Opening' : 'Starting'} in {left}… <Key>Enter</Key> now · <Key>Esc</Key> stop</> : <><Key>Enter</Key> {existing ? 'open' : 'start'} · <Key>Esc</Key> close</>)
                : <>Say it again with <Key>V</Key>, or fix it in New task</>}
            </span>
            <ActionButton label="Cancel" variant="secondary" size="sm" onClick={dismiss} />
            {existing
              ? <ActionButton label="Start new" variant="secondary" size="sm" onClick={() => setForceNew(true)} />
              : <ActionButton label="Edit" variant="secondary" size="sm" onClick={edit} />}
            {ready && <ActionButton label={existing ? 'Open' : 'Start now'} size="sm" loading={launching} onClick={() => void launch()} />}
          </div>
        </>
      )}
    </div>
  )
}

const chip = { display: 'inline-flex', alignItems: 'center', gap: '5px', height: '22px', padding: '0 8px', borderRadius: '7px', fontSize: '12px', background: soft('--ink-2'), color: 'var(--ink-2)' }

const mcpLabel = (c: Command) => {
  const mode = c.mcps ?? 'defaults'
  if (mode === 'none') return 'no MCPs'
  const names = mcpDefaults.value
  if (mode === 'all' || !names) return 'all MCPs'
  return names.length ? `MCPs: ${names.join(', ')}` : 'no MCPs'
}

const Understood: FunctionComponent<{ command: Command; plan: Plan }> = ({ command, plan }) => {
  const type = getTypeStyle(sessionTypeOf(command.type))
  const what = command.ticket ?? (command.type === 'review' && command.task ? `PR ${command.task}` : command.description ?? command.task)
  return (
    <div class="flex items-center flex-wrap" style={{ gap: '6px' }}>
      <span class="tchip" style={type.vars}><span class={type.icon} aria-hidden="true" />{quickLabel(command.type)}</span>
      <span style={chip}><span class="i-lucide-folder" />{plan.body.project ? String(plan.body.project) : 'no project'}</span>
      {what && <span style={chip}><span class="i-lucide-ticket" />{what}</span>}
      {plan.account && <span style={chip}><span class="i-lucide-user" />{plan.account}</span>}
      <span style={chip}>{getHarnessStyle(plan.harness).label}</span>
      <span style={chip}>{plan.body.model ? String(plan.body.model) : 'default model'}</span>
      {plan.harness === 'claude' && <span style={chip}><span class="i-lucide-plug" />{mcpLabel(command)}</span>}
      {command.skipPermissions && (
        <span style={{ ...chip, background: `color-mix(in srgb, ${RED} 18%, transparent)`, color: RED }}>
          <span class="i-lucide-shield-off" />skips permissions
        </span>
      )}
    </div>
  )
}
