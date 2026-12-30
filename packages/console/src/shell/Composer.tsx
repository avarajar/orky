import { type FunctionComponent } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { signal } from '@preact/signals'
import { showToast } from '@forge-dev/ui'
import { BranchInput } from '../components/BranchInput.js'
import { ClaudeTools } from '../components/ClaudeTools.js'
import { HarnessPicker } from '../components/HarnessPicker.js'
import { ModelSelect } from '../components/ModelPicker.js'
import { VoiceButton, VoiceLanguage } from '../components/VoiceButton.js'
import { errorText } from '../config/api.js'
import { cleanBranch } from '../config/branches.js'
import { disabledFor, loadedMcps, loadStartTools, mcpDefaults, startToolsOf } from '../config/mcps.js'
import { projectOfLink, startHint, takenDir, type StartFix } from '../config/start.js'
import type { ScopeView } from '../config/startInstructions.js'
import { findCell, QUICK_TYPES, quickLabel, type QuickType } from '../config/types.js'
import { appendText } from '../config/voice.js'
import { harnesses, loadHarnesses } from '../hooks/useHarnesses.js'
import { act, begin, checksFor, connect, draftOf, isBusy, kindOf, loadRepositories, planStart, repositories, setDraft, type Draft } from '../state/actions.js'
import { accounts, NO_PROJECT, projectOfId, projects, sessionOf } from '../state/live.js'
import { dialog, focusKey, go, hashOf, lastProject, route, toPage, toSession } from '../state/nav.js'
import { baseOf, instructions, loadBase, loadInstructions, scopeKey, tokenWords } from '../state/projectSetup.js'
import { Icon } from './Icon.js'
import { Growing } from './pieces.js'
import { Segment } from './Segment.js'

// Where a session starts: what to do, and what it runs on. It opens up when you write in it.

type Panel = 'base' | 'model' | 'mcps' | 'every' | 'name'

const KINDS: QuickType[] = ['general', 'dev', 'review', 'loop']
const EVERY: Array<[string, string]> = [['', 'At its own pace'], ['5m', 'Every 5 min'], ['15m', 'Every 15 min'], ['30m', 'Every 30 min'], ['1h', 'Every hour'], ['6h', 'Every 6 hours']]
const WORKFLOWS: Array<[string, string]> = [['', 'Any workflow'], ['feature', 'Feature'], ['bugfix', 'Bug fix'], ['refactor', 'Refactor']]
// the panels that are one field you type in
interface Typed { about: string; label: string; hint: string; of: (d: Draft) => string | undefined; set: (v: string) => Partial<Draft> }
const TYPED: Partial<Record<Panel, Typed>> = {
  model: { about: 'Any model name this agent takes', label: 'Model name', hint: 'Model name', of: d => d.model, set: v => ({ model: v.trim() }) },
  every: { about: 'How often, as 30s, 45m or 2h', label: 'How often', hint: '45m', of: d => d.every, set: v => ({ every: v.trim() }) },
  name: { about: 'The name of its branch and session', label: 'Name', hint: 'fix-login', of: d => d.name, set: v => ({ name: v.replace(/\s+/g, '-') }) },
}
// a project's own picks; another project starts from its own again
const PICKS: Partial<Draft> = { account: undefined, agent: undefined, harness: undefined, model: undefined, disabledMcps: undefined, base: undefined, noTicket: undefined }

// why the last start failed, by draft
const failed = signal<Record<string, { text: string; open?: string }>>({})
const fail = (key: string, why?: { text: string; open?: string }) => {
  const { [key]: _was, ...rest } = failed.value
  failed.value = why ? { ...rest, [key]: why } : rest
}

const start = (key: string, d: Draft, project: string, account: string) => act(`start ${key}`, async () => {
  const from = hashOf(route.value)
  fail(key)
  try {
    const id = await begin(d, project, account)
    setDraft(key, { ...PICKS, text: '', kind: undefined, every: undefined, workflow: undefined, name: undefined })
    if (hashOf(route.value) === from) go(toSession(id))
    else showToast('Your session started', 'success', { label: 'Open', run: () => go(toSession(id)) })
  } catch (err) {
    const text = errorText(err)
    const dir = takenDir(text, kindOf(d))
    const open = dir && sessionOf(`${project}::${dir}`) ? `${project}::${dir}` : undefined
    fail(key, { text: open ? 'There is already a session for this.' : text, open })
    if (hashOf(route.value) !== from) showToast(`Your session did not start: ${text}`, 'error')
  }
})

const Instructions: FunctionComponent<{ project: string; view: ScopeView }> = ({ project, view }) => {
  const unread = (view.config ?? view.inherits?.config)?.links.some(l => !l.snapshot)
  return (
    <button type="button" class={`o-txt o-insb ${unread ? 'o-warn' : ''}`} title="What the agent reads before your task" onClick={() => { dialog.value = { type: 'instructions', kind: 'project', name: project } }}>
      {unread ? 'Instructions: a page was never read' : view.composed ? `${view.config ? 'Project' : 'Account'} instructions, ${tokenWords(view.composed)}` : 'No start instructions'}
    </button>
  )
}

const FIX: Record<StartFix, string> = { connect: 'Connect', accounts: 'See accounts', claude: 'Use Claude Code', anyway: 'Start without it' }

const ProjectPick: FunctionComponent<{ value: string; onChange: (project: string) => void }> = ({ value, onChange }) => {
  const own = projects.value.filter(p => p.registered)
  const byAccount = [...new Set(own.map(p => p.account))]
  const options = (list: typeof own) => list.map(p => <option key={p.id} value={p.id}>{p.id}</option>)
  return (
    <select class="o-pick o-bare" aria-label="Project" title="The project it starts in" value={value} onChange={e => onChange(e.currentTarget.value)}>
      {byAccount.length > 1 ? byAccount.map(a => <optgroup key={a} label={a}>{options(own.filter(p => p.account === a))}</optgroup>) : options(own)}
      <option value={NO_PROJECT}>No project</option>
    </select>
  )
}

export const Composer: FunctionComponent<{ draft: string; project?: string; label: string }> = ({ draft: key, project: fixed, label }) => {
  const box = useRef<HTMLDivElement>(null)
  const [inside, setInside] = useState(false)
  const [panel, setPanel] = useState<Panel | null>(null)
  const d = draftOf(key)
  const usual = projectOfId(lastProject.value ?? '')?.registered ? lastProject.value! : projects.value.find(p => p.registered)?.id ?? NO_PROJECT
  const project = fixed ?? (d.project && (d.project === NO_PROJECT || projectOfId(d.project)) ? d.project : usual)
  const inProject = Boolean(projectOfId(project)?.registered)
  const place = inProject ? project : NO_PROJECT
  const kind = inProject ? kindOf(d) : 'general'
  const account = d.account ?? (inProject ? projectOfId(project)!.account : accounts.value[0]) ?? ''
  const plan = planStart(d, kind, place, account)
  const picked = Boolean(d.kind || d.harness || d.model !== undefined || d.disabledMcps || d.base || d.account || d.name || d.workflow || d.every)
  const open = inside || panel !== null || Boolean(d.text) || picked
  const sending = isBusy(`start ${key}`)
  const failure = failed.value[key]
  const checks = checksFor(d, kind, place, account)

  const claude = plan.harness === 'claude'
  const reads = open && kind === 'dev' ? project : null
  const covered = dialog.value !== null
  const startsWith = reads ? instructions.value[scopeKey('project', reads)]?.view : undefined
  const tools = startToolsOf(plan.project, account)
  const mcps = tools ? loadedMcps(tools) : []
  const off = d.disabledMcps ?? disabledFor(mcps, 'defaults', mcpDefaults.value)
  const base = (reads && baseOf(reads)) || ''
  const doctor = harnesses.value?.available ? harnesses.value.doctor : null
  const mine = checks.length > 0 || Boolean(failure)

  useEffect(() => { if (open) { void loadHarnesses(); if (!Object.keys(repositories.value).length) void loadRepositories() } }, [open])
  useEffect(() => { if (open && claude && account) void loadStartTools(plan.project, account) }, [open, claude, plan.project, account])
  // read again once a dialog that may change them closes
  useEffect(() => {
    if (!reads || covered) return
    void loadBase(reads)
    void loadInstructions('project', reads).catch(() => {})
  }, [reads, covered])
  // what a panel sets may not exist for another kind, project or agent
  useEffect(() => {
    if ((panel === 'base' || panel === 'name') && kind !== 'dev' || panel === 'every' && kind !== 'loop' || panel === 'mcps' && !claude) setPanel(null)
  }, [panel, kind, claude])

  const change = (next: Partial<Draft>) => {
    if (failure) fail(key)
    // what you start writing stays in the project it was written for
    setDraft(key, { ...(fixed || d.project ? {} : { project }), ...next })
  }
  const show = (next: Panel) => {
    setPanel(panel === next ? null : next)
    if (panel !== next) setTimeout(() => box.current?.querySelector<HTMLElement>('.o-cm input')?.focus())
  }
  // a pasted pull request picks its own project, once: what you pick after that stays
  const write = (text: string) => {
    const project = fixed ? null : projectOfLink(text, repositories.value)
    const moves = project && project !== place && project !== projectOfLink(d.text, repositories.value)
    change({ ...(moves ? { ...PICKS, project } : {}), text, noTicket: undefined })
  }
  const close = () => {
    const was = panel
    setPanel(null)
    setTimeout(() => box.current?.querySelector<HTMLElement>(`[data-panel="${was}"]`)?.focus())
  }
  const send = () => {
    if (!d.text.trim() && !(kind === 'dev' && d.name?.trim())) return focusKey('composer')
    if (checks.length) return box.current?.querySelector<HTMLElement>('.o-stop button')?.focus()
    void start(key, { ...d, kind }, place, account)
  }
  const fix = (how: StartFix) => {
    if (how === 'connect') void act(`connect ${account}`, () => connect(account, plan.harness))
    else if (how === 'accounts') go(toPage('accounts'))
    else if (how === 'claude') change({ harness: 'claude', agent: undefined, model: undefined })
    else change({ noTicket: true })
  }
  const panelButton = (name: Panel, text: string, title: string, set: boolean, disabled = false) => (
    <button type="button" class={`o-pick o-mcb ${set ? 'o-set' : ''}`} data-panel={name} aria-expanded={panel === name} disabled={disabled} title={title} onClick={() => show(name)}><span class="o-cut">{text}</span></button>
  )
  const typed = panel && TYPED[panel]
  const ownEvery = Boolean(d.every) && !EVERY.some(([v]) => v === d.every)

  return (
    <div class={`o-comp ${open ? 'o-open' : ''}`} ref={box} tabIndex={-1} onFocusIn={() => setInside(true)}
      onFocusOut={(e) => { if (!box.current?.contains(e.relatedTarget as Node | null)) setInside(false) }}>
      <div class="o-line">
        <Growing k="composer" label={label} value={d.text} readOnly={sending} onText={write} onEnter={send} />
        {!fixed && <ProjectPick value={place} onChange={next => { setPanel(null); change({ ...PICKS, project: next }) }} />}
        <VoiceButton tone="field" target="the new session" disabled={sending} onText={text => change({ text: appendText(draftOf(key).text, text) })} />
        <button type="button" class={`o-send ${d.text.trim() && !checks.length ? 'o-ready' : ''}`} title={sending ? 'Starting' : 'Start (Enter)'} aria-label={sending ? 'Starting' : 'Start'} aria-busy={sending} disabled={sending} onClick={send}>
          <Icon name={sending ? 'spin' : 'up'} class={sending ? 'o-spin' : ''} />
        </button>
      </div>
      <div class="o-more">
        <div class="o-in">
          <div role="status" class="o-stops" hidden={!mine}>
            {failure && (
              <p class="o-stop"><span>{failure.text}</span>{failure.open && <button type="button" class="o-txt" onClick={() => go(toSession(failure.open!))}>Open it</button>}</p>
            )}
            {checks.map(c => (
              <p key={c.id} class="o-stop"><span>{c.text}</span>{c.fixes.map(how => <button key={how} type="button" class="o-txt" onClick={() => fix(how)}>{FIX[how]}</button>)}</p>
            ))}
          </div>
          <div class="o-cr">
            <Segment class="o-kinds" label="What kind of session" value={kind} onChange={next => change({ kind: next as QuickType })}
              options={KINDS.map(id => ({ id, class: `o-k-${QUICK_TYPES.find(t => t.key === id)!.sessionType}`, disabled: !inProject && id !== 'general', label: <><Icon name={id} />{quickLabel(id)}</> }))} />
            {kind === 'dev' && panelButton('base', base || d.base ? `From ${cleanBranch(d.base ?? '') || base}` : 'Base branch', 'The branch this task starts from', Boolean(d.base))}
            {startsWith && <Instructions project={project} view={startsWith} />}
            <span class="o-hint">{startHint(d, kind, inProject)}</span>
          </div>
          {panel === 'base' && (
            <div class="o-cm">
              <div class="o-cmh"><span>Only this task. Empty uses {base || 'the project’s own'}</span></div>
              <BranchInput project={project} label="Base branch" value={d.base ?? ''} placeholder={base} onInput={next => change({ base: next })} onPick={(next) => { change({ base: next }); close() }} onEnter={close} />
            </div>
          )}
          <div class="o-cr">
            <HarnessPicker kind={kind} account={account} harness={plan.harness} model={plan.model} agent={d.agent} picked={Boolean(d.harness)}
              onHarness={next => change({ harness: next, agent: undefined, model: undefined })} onAgent={a => change({ harness: a.harness, agent: a.id, model: a.model ?? '' })} />
            <ModelSelect account={account} harness={plan.harness} accountModel={(doctor && findCell(doctor, account, plan.harness)?.model) || null} value={plan.model} picked={d.model !== undefined} onChange={next => { setPanel(null); change({ model: next }) }} onType={() => { if (panel !== 'model') show('model') }} />
            {claude && panelButton('mcps', tools ? `${mcps.length - mcps.filter(m => off.includes(m.prefix)).length} of ${mcps.length} MCPs` : tools === null ? 'MCPs could not be read' : 'Reading MCPs', 'Which MCPs it starts with', Boolean(d.disabledMcps), !tools)}
            {kind === 'loop' && (
              <select class={`o-pick ${d.every ? 'o-set' : ''}`} data-panel="every" aria-label="How often" value={ownEvery || panel === 'every' ? 'own' : d.every ?? ''}
                onChange={(e) => { const v = e.currentTarget.value; if (v === 'own') { if (panel !== 'every') show('every') } else { setPanel(null); change({ every: v }) } }}>
                {EVERY.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                <option value="own">{ownEvery ? `Every ${d.every}` : 'Another pace'}</option>
              </select>
            )}
            {kind === 'dev' && (
              <select class={`o-pick ${d.workflow ? 'o-set' : ''}`} aria-label="Workflow" title="How the task is worked" value={d.workflow ?? ''} onChange={e => change({ workflow: e.currentTarget.value })}>
                {WORKFLOWS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
              </select>
            )}
            {kind === 'dev' && panelButton('name', d.name?.trim() ? `Named ${d.name.trim()}` : 'Own name', 'Name the task yourself, and write only its description', Boolean(d.name))}
            {accounts.value.length > 1 && (
              <select class={`o-pick ${d.account ? 'o-set' : ''}`} aria-label="Account" title="The account it runs on" value={account} onChange={e => change({ ...PICKS, base: d.base, account: e.currentTarget.value })}>
                {accounts.value.map(a => <option key={a} value={a}>{a}</option>)}
              </select>
            )}
            {plan.skips && <span class="o-free" title="It runs commands and edits files without asking you first"><Icon name="bolt" />Runs without asking</span>}
            <VoiceLanguage />
          </div>
          {panel === 'mcps' && tools && <div class="o-cm"><ClaudeTools tools={tools} disabled={off} onChange={next => change({ disabledMcps: next })} /></div>}
          {typed && (
            <div class="o-cm">
              <div class="o-cmh"><span>{typed.about}</span></div>
              <div class="o-brf">
                <input class="o-field o-mono" autocomplete="off" spellcheck={false} aria-label={typed.label} placeholder={typed.hint} value={typed.of(d) ?? ''}
                  onInput={e => change(typed.set(e.currentTarget.value))} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); close() } }} />
                <button type="button" class="o-btn" onClick={close}>Use it</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
