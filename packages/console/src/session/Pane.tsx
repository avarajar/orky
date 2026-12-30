import { type FunctionComponent } from 'preact'
import { UpdatesPane } from '../components/SessionUpdates.js'
import { VoiceButton } from '../components/VoiceButton.js'
import { Fresh, IconButton, Kbd } from '../shell/pieces.js'
import type { SessionView } from '../state/live.js'
import { focusKey, paneOf, setPane, type PaneName } from '../state/nav.js'
import { About } from './About.js'
import { Changes } from './Changes.js'
import { brokenSource, firstPane, shownPane, tabsOf } from './panes.js'
import { StartAgain } from './Talk.js'
import { isRunning, restartAgent } from './run.js'
import { closeTerm, pasteInto, reconnect, TermBox, termOf } from './terminals.js'

export const paneId = (id: string): string => `pane-${id.replace(/[^\w-]/g, '-')}`

export const PaneTabs: FunctionComponent<{ s: SessionView; current: PaneName | null }> = ({ s, current }) => {
  const tabs = tabsOf(s)
  const broken = brokenSource(s)
  const open = (name: PaneName, focus = false) => {
    setPane(s.id, { name, open: true })
    if (focus || !current) setTimeout(() => focusKey(`pane-${name}`))
  }
  const onKeyDown = (e: KeyboardEvent) => {
    const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!by || e.metaKey || e.ctrlKey || e.altKey) return
    const i = tabs.findIndex(t => (e.target as HTMLElement).dataset.k === `pane-${t.name}`)
    e.preventDefault()
    e.stopPropagation()
    open(tabs[(i + by + tabs.length) % tabs.length].name, true)
  }
  if (current && tabs.length === 1) return <h2 class="o-only">{tabs[0].label}</h2>
  return (
    <div class="o-seg" role="tablist" aria-label="More about this session" onKeyDown={onKeyDown}>
      {tabs.map((t, i) => (
        <button key={t.name} type="button" role="tab" data-k={`pane-${t.name}`} aria-selected={current === t.name} aria-controls={current === t.name ? paneId(s.id) : undefined} tabIndex={(current ? current === t.name : i === 0) ? 0 : -1} onClick={() => open(t.name)}>
          {t.label}
          {t.name === 'updates' && (s.fresh > 0 ? <Fresh s={s} /> : broken && <span class="o-warn" title={broken}><span class="o-sr">{broken}</span><span aria-hidden="true">!</span></span>)}
          <Kbd>{t.keys}</Kbd>
        </button>
      ))}
    </div>
  )
}

// a login shell in the session's folder
const Shell: FunctionComponent<{ s: SessionView }> = ({ s }) => {
  const t = termOf(s.id, 'shell')
  return (
    <div class="o-termbox">
      <TermBox id={s.id} kind="shell" label="Terminal in the session’s folder" />
      {t?.state.value === 'over' && (
        <div class="o-ended" role="status">
          <span>This terminal ended.</span>
          <button type="button" class="o-btn o-main" onClick={() => reconnect(s.id, 'shell')}>Open a new one</button>
          <button type="button" class="o-btn o-bare" onClick={() => { setPane(s.id, { name: 'about' }); setTimeout(() => closeTerm(s.id, 'shell')) }}>Close it</button>
        </div>
      )}
    </div>
  )
}

// the agent's own screen: the centre for harnesses without a conversation, a pane for Claude Code
export const AgentScreen: FunctionComponent<{ s: SessionView }> = ({ s }) => {
  const t = termOf(s.id, 'agent')
  const busy = isRunning(s.id)
  const over = t?.state.value === 'over'
  // a login starts when its terminal connects
  if (busy || (!s.live && !t && s.kind !== 'login')) {
    return (
      <div class="o-termbox o-notrun">
        <div class="o-none">
          <p role={busy ? 'status' : undefined}>{busy ? 'Starting its agent' : s.archived ? 'This session is done.' : 'Its agent is not running.'}</p>
          {!busy && <div class="o-acts"><StartAgain s={s} /></div>}
        </div>
      </div>
    )
  }
  return (
    <div class="o-termbox">
      <TermBox id={s.id} kind="agent" label={`${s.harnessName}’s screen`} />
      {over ? (
        <div class="o-ended" role="status">
          <span>It ended.</span>
          <button type="button" class="o-btn o-main" onClick={() => { if (s.kind === 'login') reconnect(s.id, 'agent'); else void restartAgent(s) }}>Restart</button>
        </div>
      ) : (
        <div class="o-tvoice"><VoiceButton tone="terminal" target={`${s.harnessName}’s prompt`} onText={text => pasteInto(s.id, 'agent', text)} /></div>
      )}
    </div>
  )
}

export const Pane: FunctionComponent<{ s: SessionView }> = ({ s }) => {
  const current = shownPane(s)
  const { full } = paneOf(s.id)
  const term = current === 'terminal' || current === 'agent'
  const close = () => {
    setPane(s.id, { open: false, full: false })
    setTimeout(() => focusKey('openpane'))
  }
  return (
    <aside class="o-sheet o-pane" id={paneId(s.id)} aria-label={current === 'agent' ? 'Claude Code’s screen' : 'More about this session'}>
      <header class="o-bar">
        {current === 'agent'
          ? <><IconButton icon="back" label="Back" onClick={() => setPane(s.id, { name: firstPane(s) })} /><h2 class="o-only">Claude Code</h2></>
          : <PaneTabs s={s} current={current} />}
        <div class="o-br">
          <IconButton class="o-widepane" icon="full" k="full" keys="F" label={full ? 'Show the conversation' : 'Give it the whole width'} hint={full ? 'Show the conversation (F)' : 'Give it the whole width (F)'} aria-pressed={full} onClick={() => setPane(s.id, { full: !full })} />
          <IconButton icon="x" k="closepane" keys="\" label="Close this pane" hint="Close (\)" onClick={close} />
        </div>
      </header>
      {term ? (current === 'agent' ? <AgentScreen s={s} /> : <Shell s={s} />) : (
        <PaneScroll key={`${s.id} ${current}`}>
          {current === 'updates' ? <UpdatesPane s={s} /> : current === 'changes' ? <Changes s={s} /> : <About s={s} />}
        </PaneScroll>
      )}
    </aside>
  )
}

const PaneScroll: FunctionComponent = ({ children }) => (
  <div class="o-scroll" onScroll={e => e.currentTarget.parentElement?.classList.toggle('o-scrolled', e.currentTarget.scrollTop > 10)}><div class="o-pb">{children}</div></div>
)

