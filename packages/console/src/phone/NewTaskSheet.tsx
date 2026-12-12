import type { FunctionComponent } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { signal } from '@preact/signals'
import { showToast } from '@forge-dev/ui'
import { QUICK_TYPES, TYPE_STYLES, getHarnessStyle, quickLabel, sessionTypeOf, type QuickType } from '../config/types.js'
import { parseVoiceCommand, ticketPrefixesOf, type VoiceCommand } from '../config/voiceCommand.js'
import { quickHarness, quickModel, quickStart, type ProjectMap, type QuickStart } from '../config/quickStart.js'
import { modelApplies } from '../config/models.js'
import { loadHarnesses } from '../hooks/useHarnesses.js'
import { loadAgents } from '../hooks/useModels.js'
import { useDictation } from '../hooks/useDictation.js'
import { phoneFetch, phonePost } from './phoneApi.js'
import { phoneStartFrom } from './config.js'
import { loadSpaces, loadStates, phoneSpaces } from './store.js'

export type SheetMode = 'voice' | 'type'
// the dock opens it in either mode
export const newTaskSheet = signal<SheetMode | null>(null)

// long enough to read what was understood and cancel, short enough to feel hands-free
const COUNTDOWN_MS = 3000

export const MicIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">
    <rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
  </svg>
)

const projectsLoaded = signal<ProjectMap | null>(null)

async function loadProjects(): Promise<void> {
  const res = await phoneFetch<ProjectMap>('/api/cw/projects')
  if (res.ok && res.data) projectsLoaded.value = res.data
}

// accounts are not on the phone's allowlist; the projects name the ones that matter
const accountsOf = (projects: ProjectMap) => [...new Set(Object.values(projects).map(p => p.account).filter(Boolean))]

// starts through the start card's rules, then runs it on the Mac with no console open
async function runStart(q: QuickStart): Promise<boolean> {
  const outcome = await quickStart(q)
  if (outcome.kind === 'drawer') {
    showToast('Finish this one on the Mac: it needs a choice only New task offers', 'info')
    return false
  }
  if (outcome.kind !== 'started') return false
  const s = outcome.session
  if (s?.sessionDir) {
    const launched = await phonePost(`/api/cw/launch/${encodeURIComponent(s.project)}/${encodeURIComponent(s.sessionDir)}`, {})
    if (!launched.ok) showToast(launched.kind === 'unreachable' ? "Can't reach the Mac: it may be asleep, offline or off Tailscale." : `Started, but it did not run yet: ${launched.error ?? 'unknown error'}`, 'error')
  }
  void loadSpaces()
  void loadStates()
  return true
}

interface Draft { type: QuickType; project: string; text: string }

// What was heard, what it reads as, and a countdown to start
const Heard: FunctionComponent<{ cmd: VoiceCommand; projects: ProjectMap; onCancel: () => void; onEdit: () => void; onDone: () => void }> = ({ cmd, projects, onCancel, onEdit, onDone }) => {
  const plan = phoneStartFrom(cmd, projects, accountsOf(projects))
  const [busy, setBusy] = useState(false)
  const started = useRef(false)
  const go = async (q: QuickStart) => {
    if (started.current) return
    started.current = true
    setBusy(true)
    const ok = await runStart(q)
    setBusy(false)
    if (ok) onDone()
  }
  useEffect(() => {
    if ('finishOnMac' in plan) return
    const timer = setTimeout(() => void go(plan), COUNTDOWN_MS)
    return () => clearTimeout(timer)
  }, [])

  const facts: Array<[string, string]> = [['type', quickLabel(cmd.type)]]
  if (cmd.project) facts.push(['project', cmd.project])
  if (!('finishOnMac' in plan)) {
    facts.push(['account', plan.account])
    const harness = quickHarness(plan)
    const model = modelApplies(plan.type, harness) ? quickModel(plan, harness) : ''
    facts.push(['agent', `${getHarnessStyle(harness).label} · ${model || 'default'}`])
  }
  return (
    <div class="ph-heard">
      <q>{cmd.transcript}</q>
      <div class="ph-parsed">{facts.map(([k, v]) => <span key={k}>{k} <b>{v}</b></span>)}</div>
      {'finishOnMac' in plan ? <>
        <p class="ph-hint" style={{ margin: '0 0 10px' }}>Finish this one on the Mac: {plan.finishOnMac}.</p>
        <div class="ph-acts">
          <button class="ph-btn" onClick={onCancel}>Try again</button>
          <button class="ph-btn primary" onClick={onEdit}>Edit</button>
        </div>
      </> : <>
        {!busy && <div class="ph-count"><i /></div>}
        <div class="ph-acts">
          <button class="ph-btn" disabled={busy} onClick={onCancel}>Cancel</button>
          <button class="ph-btn" disabled={busy} onClick={onEdit}>Edit</button>
          <button class="ph-btn primary" disabled={busy} onClick={() => void go(plan)}>{busy ? 'Starting…' : 'Start now'}</button>
        </div>
      </>}
    </div>
  )
}

const SayIt: FunctionComponent<{ projects: ProjectMap; onEdit: (d: Draft) => void }> = ({ projects, onEdit }) => {
  const [cmd, setCmd] = useState<VoiceCommand | null>(null)
  const dictation = useDictation((text) => {
    setCmd(parseVoiceCommand(text, { projects: Object.keys(projects), accounts: accountsOf(projects), ticketPrefixes: ticketPrefixesOf(phoneSpaces.value ?? []) }))
  })
  const close = () => { newTaskSheet.value = null }

  if (cmd) {
    return <Heard cmd={cmd} projects={projects} onCancel={() => setCmd(null)} onDone={close}
      onEdit={() => onEdit({ type: cmd.type, project: cmd.project ?? '', text: cmd.description ?? cmd.task ?? cmd.transcript })} />
  }
  const { phase } = dictation
  return (
    <div class="ph-voicebox">
      {dictation.setupOpen ? <>
        <p class="ph-hint" style={{ margin: 0, textAlign: 'center' }}>Voice input is not set up on the Mac yet. Set it up from a microphone in Orky on the Mac, or type it.</p>
        <button class="ph-btn" style={{ flex: 'none', padding: '0 18px' }} onClick={() => { dictation.closeSetup(); onEdit({ type: 'dev', project: '', text: '' }) }}>Type it</button>
      </> : <>
        <button
          class={phase === 'recording' ? 'ph-mic big rec' : 'ph-mic big'}
          aria-label={phase === 'recording' ? 'Stop' : 'Talk'}
          disabled={phase === 'opening' || phase === 'transcribing'}
          onClick={() => phase === 'recording' ? dictation.stop() : void dictation.start()}
        ><MicIcon /></button>
        {phase === 'recording' && <div class="ph-wave" aria-hidden="true">{Array.from({ length: 14 }, (_, i) => <i key={i} style={{ animationDelay: `${i * 0.07}s` }} />)}</div>}
        <div class="ph-hint" style={{ margin: 0 }}>
          {phase === 'recording' ? `Listening… ${dictation.seconds} s · tap to stop` : phase === 'transcribing' ? 'Reading what you said…' : phase === 'opening' ? 'Opening the microphone…' : 'Tap to talk · tap again to stop'}
        </div>
      </>}
    </div>
  )
}

const TypeIt: FunctionComponent<{ projects: ProjectMap; draft: Draft; onChange: (d: Draft) => void }> = ({ projects, draft, onChange }) => {
  const [busy, setBusy] = useState(false)
  const names = Object.keys(projects).sort()
  const general = draft.type === 'general'
  const ready = general || (draft.project && draft.text.trim())
  const start = async () => {
    const account = (draft.project ? projects[draft.project]?.account : '') || (general ? accountsOf(projects)[0] ?? '' : '')
    setBusy(true)
    const ok = await runStart({ type: draft.type, project: draft.project, account, value: draft.text.trim(), projects })
    setBusy(false)
    if (ok) newTaskSheet.value = null
  }
  return (
    <div>
      <div class="ph-lbl">Type</div>
      <div class="ph-chips">
        {QUICK_TYPES.map(t => (
          <button key={t.key} class={draft.type === t.key ? 'ph-chip on' : 'ph-chip'} style={TYPE_STYLES[sessionTypeOf(t.key)].vars} onClick={() => onChange({ ...draft, type: t.key })}>{quickLabel(t.key)}</button>
        ))}
      </div>
      <div class="ph-lbl">Project{general ? ' (optional)' : ''}</div>
      <div class="ph-chips">
        {names.length === 0 && <span class="ph-hint" style={{ margin: 0 }}>No CW projects yet</span>}
        {names.map(name => (
          <button key={name} class={draft.project === name ? 'ph-chip on' : 'ph-chip'} onClick={() => onChange({ ...draft, project: draft.project === name && general ? '' : name })}>{name}</button>
        ))}
      </div>
      {!general && <>
        <div class="ph-lbl">What should it do</div>
        <textarea class="ph-textarea" placeholder="Ticket id, PR number or a sentence…" value={draft.text} onInput={e => onChange({ ...draft, text: (e.currentTarget as HTMLTextAreaElement).value })} />
      </>}
      <div class="ph-acts"><button class="ph-btn primary" disabled={!ready || busy} onClick={start}>{busy ? 'Starting…' : 'Start'}</button></div>
      <div class="ph-hint" style={{ margin: '10px 0 0' }}>Account, harness and model come from the Agents page defaults.</div>
    </div>
  )
}

// the dock's sheet: say what to start, or pick it
export const NewTaskSheet: FunctionComponent = () => {
  const mode = newTaskSheet.value
  const [draft, setDraft] = useState<Draft>({ type: 'dev', project: '', text: '' })
  useEffect(() => {
    if (!mode) return
    if (!projectsLoaded.value) void loadProjects()
    void loadHarnesses()
    void loadAgents()
  }, [mode])
  const projects = projectsLoaded.value ?? {}
  const close = () => { newTaskSheet.value = null }

  return <>
    <div class={mode ? 'ph-scrim on' : 'ph-scrim'} onClick={close} />
    <div class={mode ? 'ph-sheet on' : 'ph-sheet'} role="dialog" aria-modal="true" aria-label="New task" aria-hidden={!mode}>
      <div class="ph-grab" />
      <div class="ph-seg">
        <button class={mode === 'voice' ? 'on' : ''} onClick={() => { newTaskSheet.value = 'voice' }}>Say it</button>
        <button class={mode === 'type' ? 'on' : ''} onClick={() => { newTaskSheet.value = 'type' }}>Type it</button>
      </div>
      {mode === 'voice' && <>
        <h3>Say what to start</h3>
        <div class="ph-hint">“task en orky: export the session list to CSV”</div>
        <SayIt projects={projects} onEdit={(d) => { setDraft(d); newTaskSheet.value = 'type' }} />
      </>}
      {mode === 'type' && <TypeIt projects={projects} draft={draft} onChange={setDraft} />}
    </div>
  </>
}
