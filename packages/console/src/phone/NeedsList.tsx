import type { FunctionComponent } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import type { SessionStateEntry } from '@forge-dev/core'
import { getTypeStyle, projectOf, stateToken } from '../config/types.js'
import { useNow } from '../hooks/useNow.js'
import { StateSticker } from '../components/StateSticker.js'
import { ageText, allTasks, awakeLine, blockText, permissionView, phoneSections, shortWait, toolBlock, type PhoneCard } from './config.js'
import { answerPermission, loadAsk, loadPrompt, phonePrompts, loadTools, phoneTools, phoneAsks, phoneMe, phoneSpaces, phoneStates, phoneUpdateCounts, resumeSession, sendReply, watchPhoneData } from './store.js'
import { commentSessions } from '../config/lane.js'
import { sessionKey, sessionLabel } from '../config/types.js'
import { updatesSheetOpen } from './UpdatesSheet.js'
import { useDictation } from '../hooks/useDictation.js'
import { enablePush, phonePush, refreshPush } from './push.js'
import { MicIcon, NewTaskSheet, newTaskSheet } from './NewTaskSheet.js'
import { sessionPath } from './phoneApi.js'
import { navigate } from './nav.js'
import { CloseButton } from './CloseButton.js'
import { MenuChoices } from './MenuChoices.js'

const open = (card: PhoneCard) => {
  if (card.session.sessionDir) navigate(sessionPath(card.session.project, card.session.sessionDir))
}

const ResumeButton: FunctionComponent<{ card: PhoneCard }> = ({ card }) => {
  const [busy, setBusy] = useState(false)
  const dir = card.session.sessionDir
  if (!dir) return null
  const resume = async () => {
    setBusy(true)
    try { await resumeSession(card.session.project, dir) } finally { setBusy(false) }
  }
  return <button class="ph-btn" disabled={busy} onClick={resume}>{busy ? 'Resuming…' : 'Resume'}</button>
}

const TypeBlock: FunctionComponent<{ type: string }> = ({ type }) => {
  const style = getTypeStyle(type)
  return <span class="ph-tblk" style={style.vars}>{style.label}</span>
}

// hold the answer in your voice: what Whisper hears goes straight to the session
const VoiceReply: FunctionComponent<{ card: PhoneCard }> = ({ card }) => {
  const dir = card.session.sessionDir
  const dictation = useDictation((text) => { if (dir) void sendReply(card.session.project, dir, text) })
  const { phase } = dictation
  if (!dir) return null
  return (
    <button
      class={phase === 'recording' ? 'ph-btn rec' : 'ph-btn'}
      style={{ flex: '.6' }}
      aria-label={phase === 'recording' ? 'Stop and send' : 'Reply by voice'}
      disabled={phase === 'opening' || phase === 'transcribing'}
      onClick={() => phase === 'recording' ? dictation.stop() : void dictation.start()}
    >{phase === 'recording' ? `■ ${dictation.seconds} s` : phase === 'transcribing' ? '…' : '🎤'}</button>
  )
}

const PermissionButtons: FunctionComponent<{ card: PhoneCard; since: number }> = ({ card, since }) => {
  const [busy, setBusy] = useState(false)
  const dir = card.session.sessionDir
  useEffect(() => { if (dir) void loadPrompt(card.key, card.session.project, dir, since) }, [card.key, since])
  const view = permissionView(phonePrompts.value[card.key])
  const answer = async (a: 'allow' | 'deny') => {
    if (!dir) return
    setBusy(true)
    try { await answerPermission(card.session.project, dir, a) } finally { setBusy(false) }
  }
  if (view.kind === 'elsewhere') return <button class="ph-btn" onClick={() => open(card)}>Answer on the Mac</button>
  if (view.kind === 'menu' && dir) return <MenuChoices view={view} project={card.session.project} sessionDir={dir} since={since} />
  const can = (a: 'allow' | 'deny') => view.kind === 'answer' && view.answers.includes(a)
  return <>
    <button class="ph-btn ok" disabled={busy || !can('allow')} onClick={() => answer('allow')}>Allow</button>
    <button class="ph-btn" disabled={busy || !can('deny')} onClick={() => answer('deny')}>Deny</button>
  </>
}

const NeedCard: FunctionComponent<{ card: PhoneCard; entry: SessionStateEntry }> = ({ card, entry }) => {
  const project = projectOf(card.session)
  const dir = card.session.sessionDir
  useEffect(() => {
    if (card.action === 'reply' && dir) {
      void loadAsk(card.key, card.session.project, dir, entry.since)
      if ((card.session.harness ?? 'claude') === 'claude') void loadTools(card.session)
    }
  }, [card.key, card.action, entry.since])
  const tools = card.action === 'reply' ? phoneTools.value[card.key] : undefined
  const block = tools ? toolBlock(tools.tools, tools.mcps) : null
  const ask = card.ask ?? (card.action === 'reply' ? phoneAsks.value[card.key] ?? null : null)
  return (
    <div class="ph-card need" style={{ '--c': `var(${stateToken(entry)})` }}>
      <div class="ph-row1">
        <TypeBlock type={card.session.type} />
        {project && <span class="ph-proj">{project}</span>}
        <StateSticker entry={entry} />
        {card.waitMs != null && <span class="ph-wait">{shortWait(card.waitMs)}</span>}
      </div>
      <button class="ph-title" onClick={() => open(card)}>{card.label}</button>
      {block && <div class="ph-block">{blockText(block)}</div>}
      {card.ask ? <div class="ph-ask"><code>{card.ask}</code></div> : ask && <div class="ph-ask">“{ask}”</div>}
      <div class="ph-acts">
        {card.action === 'permission' ? (
          <PermissionButtons card={card} since={entry.since} />
        ) : card.action === 'reply' ? (
          <>
            <button class="ph-btn primary" onClick={() => open(card)}>Reply</button>
            <VoiceReply card={card} />
          </>
        ) : card.action === 'resume' ? (
          <ResumeButton card={card} />
        ) : (
          <button class="ph-btn" onClick={() => open(card)}>Open</button>
        )}
        <CloseButton project={card.session.project} sessionDir={dir} />
      </div>
    </div>
  )
}

// `old`: a row of All tasks, which runs back weeks, so it names the project and counts days
const MiniRow: FunctionComponent<{ card: PhoneCard; now: number; idle?: boolean; old?: boolean }> = ({ card, now, idle, old }) => {
  const opened = Date.parse(card.session.last_opened)
  const ms = !idle && !old && card.waitMs != null ? card.waitMs : Number.isFinite(opened) ? now - opened : null
  return (
    <button class={idle || old ? 'ph-mini idle' : 'ph-mini'} onClick={() => open(card)}>
      <span class="ph-dot" />
      <TypeBlock type={card.session.type} />
      <span class="ph-mini-t">{card.label}{old && <span class="ph-mini-p">{card.session.project}</span>}</span>
      {ms != null && <span class="ph-mini-m">{old ? ageText(ms) : shortWait(ms)}</span>}
    </button>
  )
}

// a session with unread comments on its ticket or pull requests; opening it shows them
const CommentRow: FunctionComponent<{ project: string; sessionDir: string; label: string; count: number }> = ({ project, sessionDir, label, count }) => (
  <button class="ph-mini" onClick={() => { updatesSheetOpen.value = true; navigate(sessionPath(project, sessionDir)) }}>
    <span class="led" style={{ '--lc': 'var(--state-wait)', minWidth: '24px', height: '22px', fontSize: '15px' }}>{count > 9 ? '9+' : count}</span>
    <span class="ph-mini-t">{label}<span class="ph-mini-p">{project}</span></span>
    <span class="ph-mini-m">new update{count === 1 ? '' : 's'}</span>
  </button>
)

const ALL_PAGE = 30

// every open task, folded until asked for, with a search: to pick an old one back up from the phone
const AllTasks: FunctionComponent<{ cards: (query: string) => PhoneCard[]; now: number }> = ({ cards, now }) => {
  const [shown, setShown] = useState(false)
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(ALL_PAGE)
  const all = cards('')
  const list = query.trim() ? cards(query) : all
  if (all.length === 0) return null
  return <>
    <button class="ph-sec ph-sec-btn" aria-expanded={shown} onClick={() => setShown(!shown)}>
      <span>All tasks</span><span>{all.length} {shown ? '▴' : '▾'}</span>
    </button>
    {shown && <>
      <input class="ph-search" type="search" placeholder="Find a task or project…" value={query}
        onInput={e => { setQuery((e.target as HTMLInputElement).value); setLimit(ALL_PAGE) }} />
      {list.length === 0 && <div class="ph-empty">No task matches</div>}
      {list.slice(0, limit).map(card => <MiniRow key={card.key} card={card} now={now} old />)}
      {list.length > limit && <button class="ph-more" onClick={() => setLimit(limit + ALL_PAGE)}>Show {Math.min(ALL_PAGE, list.length - limit)} more</button>}
    </>}
  </>
}

// the phone's home: what needs you with the action at hand, then what works, then what rested today
export const NeedsList: FunctionComponent = () => {
  useEffect(() => watchPhoneData(), [])
  useEffect(() => { void refreshPush() }, [])
  const now = useNow()
  const push = phonePush.value
  const spaces = phoneSpaces.value
  const states = phoneStates.value
  const { needs, working, idleToday } = phoneSections(spaces ?? [], states, now)
  const counts = phoneUpdateCounts.value
  const commented = commentSessions(spaces ?? [], states, counts)
  const line = awakeLine(phoneMe.value, spaces ?? [], working.length, now)

  return (
    <div class="ph-view">
      <div class="ph-aurora" />
      <header class="ph-hdr">
        <div>
          <h1>Orky</h1>
          {line && <div class="ph-sub">{line}</div>}
          {(push === 'ask' || push === 'needs-install') && (
            <button class="ph-notify" onClick={() => void enablePush()}>
              {push === 'ask' ? '🔔 Tell me when a session needs me' : '🔔 Add Orky to the Home Screen for notifications'}
            </button>
          )}
        </div>
        <div class="ph-counts">
          <span class="led" style={{ '--lc': 'var(--state-wait)' }} aria-label={`${needs.length} need you`}>{needs.length}</span>
          <span class="led" style={{ '--lc': 'var(--state-work)' }} aria-label={`${working.length} working`}>{working.length}</span>
        </div>
      </header>
      <div class="ph-scroll">
        {spaces === null ? <div class="ph-empty">Loading sessions…</div> : <>
          <div class="ph-sec"><span>Needs you</span>{needs.length > 1 && <span>oldest first</span>}</div>
          {needs.length === 0
            ? <div class="ph-done">Nothing needs you ✓</div>
            : needs.map(card => <NeedCard key={card.key} card={card} entry={states[card.key]!} />)}
          {commented.length > 0 && <>
            <div class="ph-sec"><span>New on tickets</span><span>{commented.length}</span></div>
            {commented.map(s => s.sessionDir && <CommentRow key={sessionKey(s)} project={s.project} sessionDir={s.sessionDir} label={sessionLabel(s)} count={counts[sessionKey(s)] ?? 0} />)}
          </>}
          {working.length > 0 && <>
            <div class="ph-sec"><span>Working</span><span>{working.length}</span></div>
            {working.map(card => <MiniRow key={card.key} card={card} now={now} />)}
          </>}
          {idleToday.length > 0 && <>
            <div class="ph-sec"><span>Idle today</span><span>{idleToday.length}</span></div>
            {idleToday.map(card => <MiniRow key={card.key} card={card} now={now} idle />)}
          </>}
          <AllTasks cards={query => allTasks(spaces, states, now, query)} now={now} />
        </>}
      </div>
      <div class="ph-dock">
        <button class="ph-field" onClick={() => { newTaskSheet.value = 'type' }}>New task…</button>
        <button class="ph-mic" aria-label="Start by voice" onClick={() => { newTaskSheet.value = 'voice' }}><MicIcon /></button>
      </div>
      <NewTaskSheet />
    </div>
  )
}
