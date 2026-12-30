import { type ComponentChildren, type FunctionComponent } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import type { PluginEntry } from '@forge-dev/core'
import { AgentRooms } from '../components/AgentRooms.js'
import { connectorsNote } from '../components/ClaudeTools.js'
import { RemoteControl } from '../components/RemoteControl.js'
import { Side } from '../components/Side.js'
import { OpenIn } from '../components/TaskLinks.js'
import { copyText, requestJson } from '../config/api.js'
import { loadedMcps, mcpChipState, needsRestart, toggleMcp, type ToolsInfo, CONNECTORS_URL } from '../config/mcps.js'
import { ago, plural } from '../config/words.js'
import { brainName, kioku, useKiokuChain } from '../hooks/useKioku.js'
import { plugins } from '../hooks/usePlugins.js'
import { stackParts, useProjectStack } from '../hooks/useProjectStack.js'
import { loadSessionMcps, loadTools, saveSessionMcps, sessionMcps, tools, toolsKey } from '../hooks/useSessionMcps.js'
import { Icon } from '../shell/Icon.js'
import { kindLabel, Meter } from '../shell/pieces.js'
import { act, isBusy } from '../state/actions.js'
import { hasGit, NO_PROJECT, pathOf, subagents, type SessionView, clock } from '../state/live.js'
import { dialog, go, toPage } from '../state/nav.js'
import { loadCommands } from './commands.js'
import { fillReply, isRunning, remember, restartAgent, stopAgent } from './run.js'
import { COMPACTS_AT, contextNote } from './conversation.js'
import { StartAgain } from './Talk.js'

const FEW_MCPS = 6
const FEW_PLUGINS = 10

const Figures: FunctionComponent<{ s: SessionView }> = ({ s }) => {
  if (s.context === null && !s.tokens && !s.cost) return null
  return (
    <>
      <div class="o-figs" title="Read from its screen">
        {s.context !== null && <div><b>{Math.round(s.context)}%</b><Meter percent={s.context} /><small>Context{s.harness === 'claude' && s.context < COMPACTS_AT - 10 ? `, compacts at ${COMPACTS_AT}%` : ''}</small></div>}
        {s.tokens && <div><b>{s.tokens}</b><small>Tokens</small></div>}
        {s.cost && <div><b>{s.cost}</b><small>Cost</small></div>}
      </div>
      {s.harness === 'claude' && contextNote(s.context) && <p class="o-why o-lift">{contextNote(s.context)}</p>}
    </>
  )
}

// stopping a turn that is running is asked twice
const Running: FunctionComponent<{ s: SessionView }> = ({ s }) => {
  const [sure, setSure] = useState<'restart' | 'stop' | null>(null)
  const busy = isRunning(s.id)
  const press = (what: 'restart' | 'stop') => {
    if (s.state === 'working' && sure !== what) return setSure(what)
    setSure(null)
    void (what === 'restart' ? restartAgent(s) : stopAgent(s))
  }
  return (
    <Side title="Agent" aside={busy ? 'One moment' : s.live ? 'Running' : s.archived ? 'Done' : 'Paused'}>
      {sure && <p class="o-sub" role="status">It is working. This stops its turn.</p>}
      <div class="o-acts">
        {!s.live ? <StartAgain s={s} /> : sure ? (
          <>
            <button type="button" class="o-btn o-main" disabled={busy} onClick={() => press(sure)}>{sure === 'restart' ? 'Stop and restart' : 'Stop it'}</button>
            <button type="button" class="o-btn o-bare" onClick={() => setSure(null)}>Cancel</button>
          </>
        ) : (
          <>
            <button type="button" class="o-btn" disabled={busy} onClick={() => press('restart')}>Restart</button>
            <button type="button" class="o-btn" disabled={busy} onClick={() => press('stop')}>Stop</button>
          </>
        )}
        {!s.archived && !sure && <button type="button" class="o-btn" onClick={() => { dialog.value = { type: 'done', id: s.id } }}>Mark as done</button>}
      </div>
    </Side>
  )
}

const Mcps: FunctionComponent<{ s: SessionView; info: ToolsInfo | null | undefined }> = ({ s, info }) => {
  const [all, setAll] = useState(false)
  const [sure, setSure] = useState(false)
  const state = sessionMcps.value[s.id]
  const claude = s.harness === 'claude'
  if (info === undefined || (claude && info && !state)) return <Side title="MCPs" aside="Reading them" />
  if (!info) return <Side title="MCPs"><p class="o-sub">They could not be read.</p></Side>
  const off = state?.disabledMcps ?? []
  const list = loadedMcps(info).map((m) => {
    const connector = m.claudeAi ? info.claudeAi?.connectors.find(c => c.name === m.name) : undefined
    const out = connector?.status === 'needs_auth'
    return { ...m, ...mcpChipState(m.prefix, off, state?.launched ?? null), out, about: connector ? `claude.ai, ${plural(connector.tools, 'tool')}` : m.title.replace(' · ', ', ') }
  }).sort((a, b) => Number(b.out) - Number(a.out) || Number(b.on) - Number(a.on) || a.name.localeCompare(b.name))
  const shown = all ? list : list.filter((m, i) => i < FEW_MCPS || m.pending)
  const note = connectorsNote(info.claudeAi)
  const saving = isBusy(`mcps ${s.id}`)
  const busy = isRunning(s.id)
  const reconnect = () => {
    open(CONNECTORS_URL, '_blank', 'noopener')
    addEventListener('focus', () => { void loadTools(s.cw.project, s.account, true) }, { once: true })
  }
  const restart = () => {
    if (s.state === 'working' && !sure) return setSure(true)
    setSure(false)
    void restartAgent(s)
  }
  return (
    <Side title="MCPs" aside={claude ? `${list.filter(m => m.on && !m.out).length} of ${list.length} on` : plural(list.length, 'server')}>
      {list.length === 0 && <p class="o-sub">None are set up for this project and account.</p>}
      {list.length > 0 && (
        <div class="o-group">
          {shown.map((m) => {
            const text = <span class={`o-ml ${m.on && !m.out ? '' : 'o-dim'}`}>{m.name}<small class={m.out ? 'o-needs' : ''}>{m.out ? 'Signed out' : m.pending ? `${m.on ? 'On' : 'Off'} after a restart` : m.about}</small></span>
            if (m.out) return <div key={m.prefix} class="o-mrow o-still">{text}<button type="button" class="o-btn" onClick={reconnect}>Reconnect</button></div>
            if (!claude) return <div key={m.prefix} class="o-mrow o-still">{text}</div>
            return (
              <label key={m.prefix} class="o-mrow">
                {text}
                <input
                  type="checkbox" role="switch" class="o-sw" aria-label={`${m.name} in this session`} checked={m.on} disabled={saving}
                  onChange={() => { void act(`mcps ${s.id}`, () => saveSessionMcps(s.cw.project, s.dir, toggleMcp(off, m.prefix))) }}
                />
              </label>
            )
          })}
        </div>
      )}
      {list.length > FEW_MCPS && <button type="button" class="o-txt" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${list.length}`}</button>}
      {note && <p class="o-why">{note}</p>}
      {claude && s.live && state && needsRestart(state.disabledMcps, state.launched) && (
        <div class="o-pend" role="status">
          <p>{sure ? 'It is working. A restart stops this turn.' : 'Claude Code reads these when it starts.'}</p>
          <button type="button" class="o-btn o-main" disabled={busy} onClick={restart}>{busy ? 'Restarting' : sure ? 'Stop and restart' : 'Restart to apply'}</button>
        </div>
      )}
    </Side>
  )
}

const runsOf = (p: PluginEntry | undefined): string[] => (p ? [...p.commands.map(c => c.name), ...p.skills.flatMap(k => (k.command ? [k.command] : []))] : [])

const Plugins: FunctionComponent<{ s: SessionView; info: ToolsInfo | null | undefined }> = ({ s, info }) => {
  const [open, setOpen] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  if (!info?.plugins.length) return null
  const byName = [...info.plugins].sort((a, b) => a.name.localeCompare(b.name))
  const on = byName.filter(p => p.enabled)
  const off = byName.filter(p => !p.enabled)
  const picked = on.find(p => p.name === open)
  const entry = picked && (plugins.value?.find(p => p.name === picked.name && p.marketplace === picked.marketplace) ?? plugins.value?.find(p => p.name === picked.name))
  const runs = runsOf(entry).slice(0, 12)
  return (
    <Side title="Plugins" aside={`${on.length} on${off.length ? `, ${off.length} off` : ''}`}>
      <div class="o-pills">
        {(all ? on : on.slice(0, FEW_PLUGINS)).map(p => (
          <button key={p.name} type="button" class="o-pill" title="See what it can run" aria-expanded={open === p.name} onClick={() => { loadCommands(); setOpen(open === p.name ? null : p.name) }}>{p.name}</button>
        ))}
        {all && off.map(p => <span key={p.name} class="o-pill o-off"><span class="o-pilltext">{p.name}, off</span></span>)}
        {(on.length > FEW_PLUGINS || off.length > 0) && <button type="button" class="o-txt" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Fewer' : `${Math.max(0, on.length - FEW_PLUGINS) + off.length} more`}</button>}
      </div>
      {picked && (
        <div class="o-runs">
          {runs.map(c => <button key={c} type="button" class="o-run" title="Put it in the reply" onClick={() => fillReply(s.id, `${c} `)}><span class="o-mono">{c}</span><Icon name="open" /></button>)}
          {!runs.length && <p class="o-sub">{plugins.value ? 'It adds tools, with nothing to run by name' : 'Reading what it runs'}</p>}
        </div>
      )}
    </Side>
  )
}

const Memory: FunctionComponent<{ s: SessionView }> = ({ s }) => {
  const chain = useKiokuChain(s.project)
  const [note, setNote] = useState<string | null>(null)
  if (!kioku.value?.installed || s.project === NO_PROJECT) return null
  const names = chain.map(brainName)
  const last = kioku.value.activity.find(a => names.includes(a.brain))
  // the agent keeps it through kioku's plugin, which only Claude Code has
  const can = s.live && s.harness === 'claude' && chain.length > 0
  const busy = isBusy(`note ${s.id}`)
  const send = async () => {
    const text = note?.trim()
    if (text && await remember(s, text)) setNote(null)
  }
  return (
    <Side title="Memory" aside={can ? <button type="button" class="o-txt" onClick={() => setNote(note === null ? '' : null)}>{note === null ? 'Remember something' : 'Cancel'}</button> : undefined}>
      {note !== null && (
        <form class="o-remember" onSubmit={(e) => { e.preventDefault(); void send() }}>
          <input
            class="o-field" value={note} maxLength={500} aria-label="What to remember" placeholder="What it should remember" ref={e => { if (e && !note) e.focus() }}
            onInput={e => setNote(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setNote(null) } }}
          />
          <button type="submit" class="o-btn o-main" disabled={busy || !note.trim()}>Keep</button>
        </form>
      )}
      {chain.length ? (
        <div class="o-chain">
          {chain.map(b => <button key={b.key} type="button" class="o-brain" title="Open Memory" onClick={() => go(toPage('memory'))}><b>{brainName(b)}</b><small>{[b.tier, plural(b.pages, 'page')].filter(Boolean).join(', ')}</small></button>)}
        </div>
      ) : <p class="o-sub">No memory is linked to this project.</p>}
      {last && <p class="o-wrote">Last kept, {ago(Date.parse(last.date), clock.value)}: {last.title}</p>}
    </Side>
  )
}

const Notes: FunctionComponent<{ s: SessionView }> = ({ s }) => {
  const [text, setText] = useState('')
  useEffect(() => { requestJson<{ content: string }>('GET', `/api/cw/notes/${pathOf(s.id)}`).then(r => setText(r.content ?? ''), () => {}) }, [s.id])
  if (!text.trim() && !s.cw.loop_prompt) return null
  return (
    <Side title={s.cw.loop_prompt ? 'What it repeats' : 'Start notes'} aside={s.cw.loop_interval ? `Every ${s.cw.loop_interval}` : undefined}>
      {s.cw.loop_prompt && <p class="o-said">{s.cw.loop_prompt}</p>}
      {text.trim() && <details class="o-notes"><summary>What it was given at the start</summary><pre class="o-well" tabIndex={0}>{text.trim()}</pre></details>}
    </Side>
  )
}

const Fact: FunctionComponent<{ name: string; children: ComponentChildren }> = ({ name, children }) => (children ? <><dt>{name}</dt><dd>{children}</dd></> : null)
const Copy: FunctionComponent<{ text: string; what: string }> = ({ text, what }) => <button type="button" class="o-mono o-cp" title={`Copy ${what.toLowerCase()}`} onClick={() => copyText(text, what)}>{text}</button>

const Facts: FunctionComponent<{ s: SessionView }> = ({ s }) => {
  const stack = stackParts(useProjectStack(s.project === NO_PROJECT ? '' : s.project))
  const provider = s.cw.provider && s.cw.provider !== 'native' ? s.cw.provider : ''
  return (
    <Side title="This session">
      <dl class="o-facts">
        <Fact name="Kind">{kindLabel(s.kind)}</Fact>
        <Fact name="Agent">{s.harnessName}</Fact>
        <Fact name="Model">{s.model || 'The agent’s own default'}</Fact>
        <Fact name="Provider">{provider}</Fact>
        <Fact name="Account">{s.account}</Fact>
        <Fact name="Ticket">{s.kind !== 'review' && s.ticket}</Fact>
        <Fact name="Workflow">{s.cw.workflow}</Fact>
        <Fact name="Branch">{s.branch && <Copy text={s.branch} what="Branch name" />}</Fact>
        <Fact name="Base">{s.branch && s.base && <span class="o-mono">{s.base}</span>}</Fact>
        <Fact name="Folder">{s.cw.worktree && <Copy text={s.cw.worktree} what="Folder path" />}</Fact>
        <Fact name="Stack">{stack.join(', ')}</Fact>
        <Fact name="Permissions">{s.cw.skipPermissions && 'It does not ask before it acts'}</Fact>
        <Fact name="Started">{s.cw.created && new Date(s.cw.created).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</Fact>
        <Fact name="Last opened">{ago(Date.parse(s.cw.last_opened), clock.value)}{s.cw.opens > 0 && `, ${plural(s.cw.opens, 'time')} in all`}</Fact>
      </dl>
    </Side>
  )
}

export const About: FunctionComponent<{ s: SessionView }> = ({ s }) => {
  const claude = s.harness === 'claude'
  const { project } = s.cw
  const info = tools.value[toolsKey(project, s.account)]
  useEffect(() => { void loadTools(project, s.account) }, [project, s.account])
  // a terminal just started has read the list again
  useEffect(() => { if (claude) void loadSessionMcps(project, s.dir) }, [s.id, s.live, s.at])
  return (
    <>
      <Figures s={s} />
      {claude && s.live && <AgentRooms s={s} view={subagents.value[s.id] ?? null} onOpen={(a) => { dialog.value = { type: 'agent', id: s.id, agent: a.id } }} />}
      <Running s={s} />
      {hasGit(s) && <OpenIn s={s} />}
      <Mcps s={s} info={info} />
      <Plugins s={s} info={info} />
      <Memory s={s} />
      {claude && s.live && <RemoteControl s={s} />}
      <Notes s={s} />
      <Facts s={s} />
    </>
  )
}
