import { type FunctionComponent } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { signal } from '@preact/signals'
import { showToast } from '@forge-dev/ui'
import type { CWSession } from '@forge-dev/core'
import { errorText, requestJson } from '../config/api.js'
import { isTypingTarget } from '../config/lane.js'
import { disabledMcpsFor, loadMcpDefaults, mcpDefaults } from '../config/mcps.js'
import { getHarnessStyle, projectOf, sessionLabel, sessionTypeOf } from '../config/types.js'
import { findExisting, misheard, missingFor, parseVoiceCommand, ticketPrefixesOf, withClipboard, type VoiceCommand as Command, type VoiceMissing } from '../config/voiceCommand.js'
import { behindModal, useDictation, useRightOption } from '../hooks/useDictation.js'
import { Icon } from '../shell/Icon.js'
import { Kbd, KindTag, Tag } from '../shell/pieces.js'
import { act, begin, checksFor, openSession, planStart, startFrom, type Draft } from '../state/actions.js'
import { accounts, NO_PROJECT, projectMap, spaces } from '../state/live.js'
import { go, toSession } from '../state/nav.js'
import { VoiceSetup } from './VoiceButton.js'

// ⌘K asks through this: each bump starts or stops listening
const listenRequest = signal(0)
export const listenForCommand = () => { listenRequest.value++ }

// long enough to read the card and press Esc, short enough to feel hands-free
const COUNTDOWN_S = 3

const MISSING: Record<VoiceMissing, string> = {
  project: 'Which project? Say “in” and its name.',
  task: 'What should it work on? Say a ticket, a pull request or what to do.',
  loop: 'Press Edit to check what the loop repeats and how often.',
}

// the same draft the composer holds, so both start alike and Edit loses nothing
function draftFrom(c: Command): Draft {
  const text = c.type === 'loop' ? c.description ?? c.task ?? c.transcript.trim() : c.description ?? c.task ?? ''
  return { text, kind: c.type, name: c.type === 'dev' && c.description && c.task ? c.task : undefined, account: c.account && accounts.value.includes(c.account) ? c.account : undefined, harness: c.harness, model: c.model }
}

const mcpWords = (c: Command): string => {
  if (c.mcps === 'none') return 'no MCPs'
  const names = mcpDefaults.value
  return c.mcps === 'all' || !names ? 'all MCPs' : names.length ? 'your usual MCPs' : 'no MCPs'
}

// ⇧ + right ⌥ or V listens; what was understood starts after a short countdown unless Esc stops it
export const VoiceCommand: FunctionComponent = () => {
  const [command, setCommand] = useState<Command | null>(null)
  const [left, setLeft] = useState<number | null>(null)
  const [launching, setLaunching] = useState(false)
  // Start new on the card sets this, for a command that matched a running session by mistake
  const [forceNew, setForceNew] = useState(false)
  useEffect(() => { void loadMcpDefaults() }, [])

  const heard = async (text: string) => {
    let c = parseVoiceCommand(text, { projects: Object.keys(projectMap.value), accounts: accounts.value, ticketPrefixes: ticketPrefixesOf(spaces.value) })
    if (c.clipboard) {
      try { c = withClipboard(c, await navigator.clipboard.readText()) } catch { /* the card says it could not */ }
    }
    setForceNew(false)
    setCommand(c)
  }
  const dictation = useDictation((text) => { void heard(text) })
  const { phase, phaseRef, start, stop } = dictation
  const listen = () => { setCommand(null); void start() }
  const toggle = () => { if (phaseRef.current === 'idle') listen(); else stop() }

  useRightOption(true, { accepts: (e) => e.shiftKey, phaseRef, start: listen, stop })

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

  const lastRequest = useRef(listenRequest.value)
  useEffect(() => {
    if (listenRequest.value === lastRequest.current) return
    lastRequest.current = listenRequest.value
    toggle()
  }, [listenRequest.value])

  const existing = command && !forceNew ? findExisting(command, spaces.value) : undefined
  const project = command?.project && projectMap.value[command.project] ? command.project : undefined
  const draft = command && draftFrom(command)
  const account = draft?.account ?? (project ? projectMap.value[project].account : accounts.value[0]) ?? ''
  const plan = command && draft ? planStart(draft, command.type, project ?? NO_PROJECT, account) : null
  const problems = !command || !draft || existing ? []
    : command.resume ? ['No open session matches. Say its project, its ticket or a word of its name.']
    : [
      ...missingFor(command).map(m => MISSING[m]),
      ...(command.clipboard ? ['The clipboard could not be read.'] : []),
      ...checksFor(draft, command.type, project ?? NO_PROJECT, account).map(c => c.text),
    ]
  const can = Boolean(command) && !problems.length

  const dismiss = () => { setCommand(null); setLeft(null) }

  const launch = async () => {
    if (!command || !draft || !plan || !can || launching) return
    setLeft(null)
    if (existing) { dismiss(); openSession(existing); return }
    setLaunching(true)
    try {
      const mode = command.mcps ?? 'defaults'
      const disabledMcps = plan.harness === 'claude' && mode !== 'defaults' ? await disabledMcpsFor(project, account, mode) : undefined
      const id = await begin({ ...draft, disabledMcps }, project ?? NO_PROJECT, account)
      dismiss()
      go(toSession(id))
    } catch (err) {
      // started meanwhile (or missed in the list): open the running one instead
      const running = /already exists/i.test(errorText(err))
        ? findExisting(command, await requestJson<CWSession[]>('GET', '/api/cw/spaces').catch(() => []))
        : undefined
      if (running) { dismiss(); openSession(running) } else showToast(errorText(err), 'error')
    } finally {
      setLaunching(false)
    }
  }
  const launchRef = useRef(launch)
  launchRef.current = launch

  const edit = () => {
    if (!command || !draft) return
    dismiss()
    const mode = command.mcps ?? 'defaults'
    const open = (disabledMcps?: string[]) => startFrom(project, { ...draft, disabledMcps })
    if (mode === 'defaults' || plan?.harness !== 'claude') open()
    else void act('voice edit', async () => open(await disabledMcpsFor(project, account, mode)))
  }

  // a new command that can start counts down; one with problems waits
  useEffect(() => { setLeft(can ? COUNTDOWN_S : null) }, [command, forceNew])
  // what comes up while it counts stops it
  useEffect(() => { if (!can) setLeft(null) }, [can])
  useEffect(() => {
    if (left === null) return
    if (left <= 0) { void launchRef.current(); return }
    const timer = setTimeout(() => setLeft(l => l === null ? null : l - 1), 1000)
    return () => clearTimeout(timer)
  }, [left])

  // Enter starts now, Esc drops the card; taken before a focused terminal sees them
  const card = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!command) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); dismiss() }
      // on one of the card's buttons Enter presses that button
      else if (e.key === 'Enter' && can && !e.isComposing && !card.current?.contains(e.target as Node)) { e.preventDefault(); e.stopPropagation(); void launchRef.current() }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [command, can])

  if (dictation.setupOpen) return <VoiceSetup onClose={dictation.closeSetup} />
  if (phase === 'idle' && !command) return null

  const what = command?.ticket ?? (command?.type === 'review' && command.task ? `PR ${command.task}` : draft?.text)
  return (
    <div class="o-heard" role="dialog" aria-label="Start by voice" ref={card}>
      {phase !== 'idle' ? (
        <div class="o-hrow" role="status">
          <Icon name={phase === 'recording' ? 'mic' : 'spin'} class={phase === 'recording' ? 'o-listening' : 'o-spin'} />
          <span class="o-grow">{phase === 'transcribing' ? 'Writing what you said' : phase === 'opening' ? 'Opening the microphone' : 'Listening. Say what to start and where'}</span>
          {phase === 'recording' && <span class="o-rec" aria-hidden="true">{dictation.seconds} s</span>}
          {phase === 'recording' && <button type="button" class="o-btn" onClick={() => stop()}>Done</button>}
          {phase === 'recording' && <button type="button" class="o-btn o-bare" onClick={() => stop(true)}>Cancel</button>}
        </div>
      ) : command && plan && (
        <>
          <p class="o-said">“{command.transcript.trim()}”</p>
          <div class="o-hrow">
            {existing ? (
              <>
                <KindTag kind={existing.type} />
                <b>{sessionLabel(existing)}</b>
                <span class="o-sub">{projectOf(existing) ? `is already open in ${projectOf(existing)}` : 'is already open'}</span>
                {misheard(command, existing) && <span class="o-sub">Heard {misheard(command, existing)}; this is the closest one.</span>}
              </>
            ) : (
              <>
                <KindTag kind={sessionTypeOf(command.type)} />
                {what && <b>{what}</b>}
                <span class="o-sub">{[project ? `in ${project}` : 'without a project', account && `as ${account}`, `on ${getHarnessStyle(plan.harness).label}`, plan.model, plan.harness === 'claude' && `with ${mcpWords(command)}`].filter(Boolean).join(', ')}</span>
                {plan.skips && <Tag token="--orange">Runs without asking</Tag>}
              </>
            )}
          </div>
          {problems.length > 0 && <div class="o-stops" role="status">{problems.map(p => <p key={p} class="o-stop">{p}</p>)}</div>}
          <div class="o-hrow o-foot2">
            <span class="o-grow" role="status">
              {launching ? 'Starting' : !can ? <>Say it again with <Kbd>V</Kbd></>
                : left !== null ? <>{existing ? 'Opens' : 'Starts'} in {left}. <Kbd>Esc</Kbd> stops it</> : <><Kbd>Enter</Kbd> {existing ? 'opens it' : 'starts it'}</>}
            </span>
            <button type="button" class="o-btn o-bare" onClick={dismiss}>Cancel</button>
            {existing
              ? <button type="button" class="o-btn" onClick={() => setForceNew(true)}>Start a new one</button>
              : <button type="button" class={`o-btn ${can ? '' : 'o-main'}`} onClick={edit}>Edit</button>}
            {can && <button type="button" class="o-btn o-main" disabled={launching} onClick={() => { void launch() }}>{existing ? 'Open' : 'Start now'}</button>}
          </div>
        </>
      )}
    </div>
  )
}
