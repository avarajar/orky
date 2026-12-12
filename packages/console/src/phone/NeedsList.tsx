import type { FunctionComponent } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import type { SessionStateEntry } from '@forge-dev/core'
import { getTypeStyle, projectOf, stateToken } from '../config/types.js'
import { useNow } from '../hooks/useNow.js'
import { StateSticker } from '../components/StateSticker.js'
import { awakeLine, blockText, permissionView, phoneSections, shortWait, toolBlock, type PhoneCard } from './config.js'
import { answerPermission, loadAsk, loadPrompt, phonePrompts, loadTools, phoneTools, phoneAsks, phoneMe, phoneSpaces, phoneStates, resumeSession, sendReply, watchPhoneData } from './store.js'
import { useDictation } from '../hooks/useDictation.js'
import { enablePush, phonePush, refreshPush } from './push.js'
import { MicIcon, NewTaskSheet, newTaskSheet } from './NewTaskSheet.js'
import { sessionPath } from './phoneApi.js'
import { navigate } from './nav.js'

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
        {card.action === 'permission' ? <>
          <PermissionButtons card={card} since={entry.since} />
          <button class="ph-btn ghost" style={{ flex: '.5' }} aria-label="Open" onClick={() => open(card)}>⋯</button>
        </> : card.action === 'reply' ? (
          <>
            <button class="ph-btn primary" onClick={() => open(card)}>Reply</button>
            <VoiceReply card={card} />
          </>
        ) : card.action === 'resume' ? <>
          <ResumeButton card={card} />
          <button class="ph-btn ghost" style={{ flex: '.5' }} aria-label="Open" onClick={() => open(card)}>⋯</button>
        </> : (
          <button class="ph-btn" onClick={() => open(card)}>Open</button>
        )}
      </div>
    </div>
  )
}

const MiniRow: FunctionComponent<{ card: PhoneCard; now: number; idle?: boolean }> = ({ card, now, idle }) => {
  const opened = Date.parse(card.session.last_opened)
  const ms = !idle && card.waitMs != null ? card.waitMs : Number.isFinite(opened) ? now - opened : null
  return (
    <button class={idle ? 'ph-mini idle' : 'ph-mini'} onClick={() => open(card)}>
      <span class="ph-dot" />
      <TypeBlock type={card.session.type} />
      <span class="ph-mini-t">{card.label}</span>
      {ms != null && <span class="ph-mini-m">{shortWait(ms)}</span>}
    </button>
  )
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
          {working.length > 0 && <>
            <div class="ph-sec"><span>Working</span><span>{working.length}</span></div>
            {working.map(card => <MiniRow key={card.key} card={card} now={now} />)}
          </>}
          {idleToday.length > 0 && <>
            <div class="ph-sec"><span>Idle today</span><span>{idleToday.length}</span></div>
            {idleToday.map(card => <MiniRow key={card.key} card={card} now={now} idle />)}
          </>}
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
