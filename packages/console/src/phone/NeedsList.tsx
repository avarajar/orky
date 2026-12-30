import type { FunctionComponent } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import type { SessionStateEntry } from '@forge-dev/core'
import { commentSessions } from '../config/lane.js'
import { needsYou, sessionKey } from '../config/types.js'
import { plural, STATE_WORD } from '../config/words.js'
import { OrkyMark } from '../components/OrkyMark.js'
import { useNow } from '../hooks/useNow.js'
import { Icon } from '../shell/Icon.js'
import { Glyph, KindIcon } from '../shell/marks.js'
import { PromptAnswers, PromptWell, promptTitle, usePrompt } from './AskCard.js'
import { Place, projectName, ProjectTile, ReplyBox, Row } from './bits.js'
import { CloseButton } from './CloseButton.js'
import { ageText, allTasks, awakeLine, blockText, phoneSections, phoneTitle, shortWait, toolBlock, viewState, type PhoneCard } from './config.js'
import { navigate } from './nav.js'
import { NewTaskSheet, newTaskSheet } from './NewTaskSheet.js'
import { sessionPath } from './phoneApi.js'
import { enablePush, phonePush, refreshPush } from './push.js'
import { loadAsk, loadTools, phoneAsks, phoneMe, phonePrompts, phoneSpaces, phoneStates, phoneTools, phoneUpdateCounts, resumeSession, watchPhoneData } from './store.js'
import { updatesSheetOpen } from './UpdatesSheet.js'

const open = (card: PhoneCard) => {
  if (card.session.sessionDir) navigate(sessionPath(card.session.project, card.session.sessionDir))
}

const stateOf = (card: PhoneCard) => viewState(phoneStates.value[card.key], Boolean(phonePrompts.value[card.key]?.menu) || phoneAsks.value[card.key]?.asks)

const ResumeButton: FunctionComponent<{ card: PhoneCard }> = ({ card }) => {
  const [busy, setBusy] = useState(false)
  const dir = card.session.sessionDir
  if (!dir) return null
  const resume = async () => {
    setBusy(true)
    try { await resumeSession(card.session.project, dir) } finally { setBusy(false) }
  }
  return <button type="button" class="ph-btn main" disabled={busy} onClick={() => void resume()}>{busy ? 'Resuming' : 'Resume'}</button>
}

// what waiting sessions said is read for every one of them, so each row says why it waits
function useAsk(card: PhoneCard, entry: SessionStateEntry | undefined) {
  const { project, sessionDir } = card.session
  useEffect(() => {
    if (card.action === 'reply' && sessionDir && entry) void loadAsk(card.key, project, sessionDir, entry.since)
  }, [card.key, card.action, entry?.since])
}

// the front one: what it asks, answered here
const NeedCard: FunctionComponent<{ card: PhoneCard; entry: SessionStateEntry }> = ({ card, entry }) => {
  const { project, sessionDir: dir } = card.session
  useAsk(card, entry)
  useEffect(() => {
    if (card.action === 'reply' && dir && (card.session.harness ?? 'claude') === 'claude') void loadTools(card.session)
  }, [card.key, card.action, entry.since])
  const prompt = usePrompt(card.key, project, dir, entry)
  const tools = card.action === 'reply' ? phoneTools.value[card.key] : undefined
  const block = tools ? toolBlock(tools.tools, tools.mcps) : null
  const state = stateOf(card)
  const title = phoneTitle(card.session)
  const says = card.action === 'permission' ? promptTitle(prompt, entry)
    : card.action === 'reply' ? phoneAsks.value[card.key]?.text || 'Waiting for you'
    : entry.exitCode ? `Stopped with code ${entry.exitCode}` : STATE_WORD[state]
  return (
    <section class="ph-card" aria-label={`${title}. ${STATE_WORD[state]}`}>
      <button type="button" class="ph-card-top" onClick={() => open(card)}>
        <span class="ph-ct"><Glyph state={state} said /><b>{projectName(card.session)}</b>{card.waitMs != null && <span class="ph-age">{shortWait(card.waitMs)}</span>}</span>
        <span class="ph-big">{says}</span>
        <span class="ph-ctx"><KindIcon kind={card.session.type} /><span>{title}</span></span>
      </button>
      {card.action === 'permission' && <PromptWell view={prompt} entry={entry} />}
      {block && <p class="ph-block"><Icon name="info" />{blockText(block)}</p>}
      {card.action === 'permission' && dir && <PromptAnswers view={prompt} project={project} sessionDir={dir} since={entry.since} brief />}
      {card.action === 'reply' && dir && <ReplyBox class="in-card" project={project} sessionDir={dir} placeholder="Reply" direct />}
      {card.action === 'resume' && <div class="ph-acts"><ResumeButton card={card} /></div>}
      <div class="ph-card-end">
        <button type="button" class="ph-txt" onClick={() => open(card)}>Open</button>
        <CloseButton project={project} sessionDir={dir} />
      </div>
    </section>
  )
}

const CardRow: FunctionComponent<{ card: PhoneCard; now: number; old?: boolean; needs?: boolean; onClick?: () => void }> = ({ card, now, old, needs, onClick }) => {
  const entry = phoneStates.value[card.key]
  useAsk(card, needs ? entry : undefined)
  const opened = Date.parse(card.session.last_opened)
  const state = stateOf(card)
  const ms = !old && card.waitMs != null && state !== 'idle' ? card.waitMs : Number.isFinite(opened) ? now - opened : null
  const title = phoneTitle(card.session)
  return (
    <button type="button" class="ph-row" aria-label={needs ? `${title}, ${projectName(card.session)}. ${STATE_WORD[state]}. Bring it to the front` : undefined} onClick={onClick ?? (() => open(card))}>
      <ProjectTile project={projectName(card.session)} />
      <span class="ph-row-t"><b>{title}</b><small><KindIcon kind={card.session.type} />{projectName(card.session)}{needs && `, ${STATE_WORD[state].toLowerCase()}`}</small></span>
      <span class="ph-row-r">{ms != null && <span class="ph-age">{old ? ageText(ms) : shortWait(ms)}</span>}<Glyph state={state} said /></span>
    </button>
  )
}

const Group: FunctionComponent<{ title: string; count?: number }> = ({ title, count, children }) => (
  <section class="ph-sec">
    <h2>{title}{count !== undefined && <span>{count}</span>}</h2>
    <div class="ph-group">{children}</div>
  </section>
)

const ALL_PAGE = 30

// every open session, folded until asked for, with a search: to pick an old one back up from the phone
const AllSessions: FunctionComponent<{ cards: (query: string) => PhoneCard[]; now: number }> = ({ cards, now }) => {
  const [shown, setShown] = useState(false)
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(ALL_PAGE)
  const all = cards('')
  const list = query.trim() ? cards(query) : all
  if (all.length === 0) return null
  return (
    <section class="ph-sec">
      <h2 class="fold"><button type="button" aria-expanded={shown} onClick={() => setShown(!shown)}>All sessions<span>{all.length}</span><Icon name="down" /></button></h2>
      {shown && <>
        <label class="ph-search"><Icon name="search" /><input type="search" aria-label="Find a session or project" placeholder="Find a session or project" value={query}
          onInput={e => { setQuery(e.currentTarget.value); setLimit(ALL_PAGE) }} /></label>
        {list.length === 0 ? <p class="ph-empty">No session matches</p> : (
          <div class="ph-group">
            {list.slice(0, limit).map(card => <CardRow key={card.key} card={card} now={now} old />)}
            {list.length > limit && <button type="button" class="ph-row more" onClick={() => setLimit(limit + ALL_PAGE)}>Show {Math.min(ALL_PAGE, list.length - limit)} more</button>}
          </div>
        )}
      </>}
    </section>
  )
}

const headline = (needs: number): string => needs === 0 ? 'Nothing waits on you' : needs === 1 ? 'One session waits on you' : `${needs} sessions wait on you`

// the phone's home: what needs you with the action at hand, then what works, then what rested today
export const NeedsList: FunctionComponent = () => {
  useEffect(() => watchPhoneData(), [])
  useEffect(() => { void refreshPush() }, [])
  const now = useNow()
  const top = useRef<HTMLHeadingElement>(null)
  // the one in front stays there until it is answered, so the buttons do not change under a finger
  const held = useRef<string | null>(null)
  const [, redraw] = useState(0)
  const push = phonePush.value
  const spaces = phoneSpaces.value
  const states = phoneStates.value
  const { needs, working, idleToday } = phoneSections(spaces ?? [], states, now)
  const counts = phoneUpdateCounts.value
  const commented = commentSessions(spaces ?? [], states, counts)
  const line = awakeLine(phoneMe.value, spaces ?? [], working.length, now)

  if (!needs.some(c => c.key === held.current)) held.current = needs[0]?.key ?? null
  const front = needs.find(c => c.key === held.current)
  const rest = needs.filter(c => c !== front)
  const bringForward = (key: string) => {
    held.current = key
    redraw(n => n + 1)
    top.current?.scrollIntoView({ block: 'end' })
    top.current?.focus({ preventScroll: true })
  }

  return (
    <div class="ph-view">
      <Place
        bar={<span class="ph-brand"><OrkyMark size={26} />Orky</span>}
        float={(
          <div class="ph-comp ph-dock">
            <button type="button" class="ph-new" onClick={() => { newTaskSheet.value = 'type' }}><Icon name="plus" />New session</button>
            <button type="button" class="ph-mic" aria-label="Start by voice" onClick={() => { newTaskSheet.value = 'voice' }}><Icon name="mic" /></button>
          </div>
        )}
      >
        <div class="ph-head">
          <h1 ref={top} tabIndex={-1}>{spaces === null ? 'Orky' : headline(needs.length)}</h1>
          {line && <p>{line[0].toUpperCase() + line.slice(1)}</p>}
        </div>
        {spaces === null ? <p class="ph-empty">Loading sessions</p> : <>
          {front && needsYou(states[front.key]) && <NeedCard key={front.key} card={front} entry={states[front.key]} />}
          {rest.length > 0 && <Group title="Also waiting" count={rest.length}>{rest.map(card => <CardRow key={card.key} card={card} now={now} needs onClick={() => bringForward(card.key)} />)}</Group>}
          {commented.length > 0 && <Group title="New on tickets" count={commented.length}>
            {commented.map(s => {
              const n = counts[sessionKey(s)] ?? 0
              return s.sessionDir && (
                <button key={sessionKey(s)} type="button" class="ph-row" onClick={() => { updatesSheetOpen.value = true; navigate(sessionPath(s.project, s.sessionDir!)) }}>
                  <ProjectTile project={projectName(s)} />
                  <span class="ph-row-t"><b>{phoneTitle(s)}</b><small><KindIcon kind={s.type} />{projectName(s)}</small></span>
                  <span class="ph-new-n"><span class="o-sr">{plural(n, 'new update')}</span><span aria-hidden="true">{n > 9 ? '9+' : n}</span></span>
                </button>
              )
            })}
          </Group>}
          {working.length > 0 && <Group title="Working" count={working.length}>{working.map(card => <CardRow key={card.key} card={card} now={now} />)}</Group>}
          {idleToday.length > 0 && <Group title="Quiet today" count={idleToday.length}>{idleToday.map(card => <CardRow key={card.key} card={card} now={now} />)}</Group>}
          <AllSessions cards={query => allTasks(spaces, states, now, query)} now={now} />
          {(push === 'ask' || push === 'needs-install') && (
            <section class="ph-sec"><div class="ph-group">
              <Row icon="bell" label={push === 'ask' ? 'Tell me when a session needs me' : 'Get notifications'} detail={push === 'ask' ? undefined : 'Add Orky to the Home Screen first'} onClick={() => void enablePush()} />
            </div></section>
          )}
        </>}
      </Place>
      <NewTaskSheet />
    </div>
  )
}
