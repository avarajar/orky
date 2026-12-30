import type { FunctionComponent } from 'preact'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { signal } from '@preact/signals'
import type { CWSession, SessionStateEntry } from '@forge-dev/core'
import { getHarnessStyle, sessionKey } from '../config/types.js'
import { STATE_WORD } from '../config/words.js'
import { useNow } from '../hooks/useNow.js'
import { Icon } from '../shell/Icon.js'
import { Glyph, KindIcon, kindLabel } from '../shell/marks.js'
import { Prose } from '../session/Prose.js'
import { rowsOf, stepsLine, stepText } from '../session/conversation.js'
import { PromptAnswers, PromptWell, promptTitle, usePrompt } from './AskCard.js'
import { PhoneSheet, Place, projectName, ProjectTile, ReplyBox, Row } from './bits.js'
import { CloseButton } from './CloseButton.js'
import { blockText, composerMode, phoneSections, phoneTitle, shortWait, toolBlock, viewState, type PhoneCard } from './config.js'
import { goBack, navigate } from './nav.js'
import { phoneFetch, screenPath } from './phoneApi.js'
import { conversationUrl, loadSessionUpdates, loadTools, openRemoteControl, phonePrompts, phoneSpaces, phoneStates, phoneTools, phoneUpdateCounts, phoneUpdates, resumeSession, watchPhoneData } from './store.js'
import { ToolsSheet, toolsSheetOpen } from './ToolsSheet.js'
import { UpdatesSheet, updatesSheetOpen } from './UpdatesSheet.js'
import { mergeConversation, type ConversationItem } from '../config/conversation.js'

const POLL_MS = 2000

type Loaded = { kind: 'loading' } | { kind: 'items' } | { kind: 'none'; error: string }

const moreOpen = signal(false)

const Steps: FunctionComponent<{ items: ConversationItem[]; live: boolean }> = ({ items, live }) => {
  const line = stepsLine(items, live)
  const spin = live && <Icon name="spin" class="o-spin" />
  if (items.length === 1) return <p class="ph-steps">{spin}{line}</p>
  return (
    <details class="ph-steps">
      <summary>{spin}<span>{line}</span></summary>
      <ol>{items.map(i => <li key={i.id}>{stepText(i.tool, i.target)}</li>)}</ol>
    </details>
  )
}

const PromptCard: FunctionComponent<{ project: string; sessionDir: string; entry: SessionStateEntry }> = ({ project, sessionDir, entry }) => {
  const view = usePrompt(`${project}::${sessionDir}`, project, sessionDir, entry)
  return (
    <section class="ph-card" aria-label={view.kind === 'menu' ? 'Question' : 'Permission'}>
      <h2 class="ph-ask-h"><Glyph state={viewState(entry, view.kind === 'menu')} said />{promptTitle(view, entry)}</h2>
      <PromptWell view={view} entry={entry} />
      <PromptAnswers view={view} project={project} sessionDir={sessionDir} since={entry.since} />
    </section>
  )
}

// everything else about the session, one tap away from its bar
const MoreSheet: FunctionComponent<{ project: string; sessionDir: string; session?: CWSession; canReply: boolean; live: boolean; watched: boolean; unread: number }> = ({ project, sessionDir, session, canReply, live, watched, unread }) => {
  const [handing, setHanding] = useState(false)
  const close = () => { moreOpen.value = false }
  const then = (go: () => void) => () => { close(); go() }
  const handOff = async () => {
    setHanding(true)
    try {
      const rc = await openRemoteControl(project, sessionDir)
      if (rc) { window.open(rc.url, '_blank', 'noopener'); close() }
    } finally { setHanding(false) }
  }
  const facts = session ? [kindLabel(session.type), getHarnessStyle(session.harness ?? 'claude').label, session.account].filter(Boolean).join(', ') : ''
  return (
    <PhoneSheet open={moreOpen.value} title={session ? phoneTitle(session) : sessionDir} onClose={close}>
      <div class="ph-about"><ProjectTile project={projectName({ project })} /><span><b>{projectName({ project })}</b><small>{facts}</small></span></div>
      <div class="ph-group">
        {(watched || unread > 0) && <Row icon="bell" label="Updates" detail="Comments on its ticket and pull requests" value={unread > 0 && <span class="ph-new-n">{unread}</span>} onClick={then(() => { updatesSheetOpen.value = true })} />}
        {canReply && <Row icon="gear" label="Tools" detail="What this session can use" onClick={then(() => { toolsSheetOpen.value = true })} />}
        <Row icon="term" label="Screen" detail="Its terminal on the Mac, read only" onClick={then(() => navigate(screenPath(project, sessionDir)))} />
        {canReply && <Row icon="open" disabled={handing} label={handing ? 'Opening' : 'Open in the Claude app'} detail={session?.account ? `The whole terminal, signed in as ${session.account}` : 'The whole terminal'} onClick={() => void handOff()} />}
      </div>
      {live && <div class="ph-group"><CloseButton row project={project} sessionDir={sessionDir} onClosed={then(goBack)} /></div>}
    </PhoneSheet>
  )
}

// One session on the phone: its Claude Code conversation, what it asks, and a box to answer it
export const Conversation: FunctionComponent<{ project: string; sessionDir: string }> = ({ project, sessionDir }) => {
  useEffect(() => watchPhoneData(), [])
  useEffect(() => () => { moreOpen.value = false; updatesSheetOpen.value = false }, [])
  const now = useNow()
  const [items, setItems] = useState<ConversationItem[]>([])
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' })
  const [resuming, setResuming] = useState(false)
  const cursor = useRef<string | null>(null)

  const session = (phoneSpaces.value ?? []).find(s => s.project === project && s.sessionDir === sessionDir)
  const key = session ? sessionKey(session) : `${project}::${sessionDir}`
  const entry = phoneStates.value[key]
  const harness = session?.harness
  const claude = (harness ?? 'claude') === 'claude'
  const unread = phoneUpdateCounts.value[key] ?? 0
  // the button shows for any session with a ticket, page or pull request watched, grey until something is new
  useEffect(() => { void loadSessionUpdates(project, sessionDir) }, [project, sessionDir, unread])
  const watched = (phoneUpdates.value[`${project}::${sessionDir}`]?.sources.length ?? 0) > 0

  // a push notification about new comments lands here with ?updates=1
  useEffect(() => {
    if (!new URLSearchParams(location.search).has('updates')) return
    history.replaceState(history.state, '', location.pathname)
    updatesSheetOpen.value = true
  }, [project, sessionDir])

  const load = async () => {
    const query = cursor.current ? `?after=${encodeURIComponent(cursor.current)}` : ''
    const res = await phoneFetch<{ items: ConversationItem[]; cursor: string }>(conversationUrl(project, sessionDir, query))
    if (res.ok) {
      if (res.data.cursor) cursor.current = res.data.cursor
      setItems(prev => mergeConversation(prev, res.data.items))
      setLoaded({ kind: 'items' })
    } else if (res.kind === 'refused') {
      setLoaded(l => (l.kind === 'items' ? l : { kind: 'none', error: res.error ?? 'No conversation known for this session yet' }))
    }
  }

  useEffect(() => {
    if (!claude) return
    cursor.current = null
    setItems([])
    setLoaded({ kind: 'loading' })
    void load()
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void load() }, POLL_MS)
    return () => clearInterval(timer)
  }, [project, sessionDir, claude])

  const card: PhoneCard | null = session ? (() => {
    const { needs, working, idleToday } = phoneSections([session], phoneStates.value, now)
    return needs[0] ?? working[0] ?? idleToday[0] ?? null
  })() : null
  const mode = card ? composerMode(card, harness) : entry && entry.state !== 'exited' ? (claude ? 'reply' : 'readonly') : (claude ? 'resume' : 'readonly')
  const state = viewState(entry, Boolean(phonePrompts.value[key]?.menu))
  const asking = entry?.state === 'permission'

  useEffect(() => { if (session && claude && entry?.state === 'waiting') void loadTools(session) }, [key, entry?.since])
  const loadedTools = phoneTools.value[key]
  const block = loadedTools ? toolBlock(loadedTools.tools, loadedTools.mcps) : null

  // the step that waits for an answer has not run: the card below shows it
  const shown = asking && items[items.length - 1]?.role === 'tool' ? items.slice(0, -1) : items
  const rows = useMemo(() => rowsOf(shown, Date.now()), [items, asking])

  const resume = async () => {
    setResuming(true)
    try { await resumeSession(project, sessionDir) } finally { setResuming(false) }
  }

  return (
    <div class="ph-view">
      <Place
        end={`${loaded.kind} ${items.length} ${state}`}
        bar={<>
          <button type="button" class="ph-round bare" aria-label="Back" onClick={goBack}><Icon name="back" /></button>
          <div class="ph-ti">
            <h1>{session ? phoneTitle(session) : sessionDir}</h1>
            <p><Glyph state={state} /><span>{STATE_WORD[state]}{entry ? ` ${shortWait(now - entry.since)}` : ''}</span>{session && <KindIcon kind={session.type} />}<span>{projectName({ project })}</span></p>
          </div>
          {(unread > 0 || watched) && (
            <button type="button" class="ph-round" aria-label={unread > 0 ? `Updates, ${unread} new` : 'Updates'} onClick={() => { updatesSheetOpen.value = true }}>
              <Icon name="bell" />{unread > 0 && <span class="ph-new-n">{unread > 9 ? '9+' : unread}</span>}
            </button>
          )}
          <button type="button" class="ph-round" aria-label="More" onClick={() => { moreOpen.value = true }}><Icon name="dots" /></button>
        </>}
        float={mode === 'reply' ? <ReplyBox project={project} sessionDir={sessionDir} blocked={asking} placeholder={asking ? 'Answer it first' : 'Reply'} />
          : mode === 'resume' ? <button type="button" class="ph-btn main ph-resume" disabled={resuming} onClick={() => void resume()}>{resuming ? 'Resuming' : 'Resume on the Mac'}</button>
          : undefined}
      >
        <main class="ph-talk">
          {!claude ? (
            <div class="ph-none">
              <p>The conversation is shown for Claude Code sessions. This one has its terminal.</p>
              <button type="button" class="ph-btn" onClick={() => navigate(screenPath(project, sessionDir))}>Show its screen</button>
            </div>
          ) : loaded.kind === 'loading' ? <p class="ph-none">Reading the conversation</p>
          : loaded.kind === 'none' ? <p class="ph-none">{loaded.error}</p>
          : <>
            {rows.map((t, i) => t.kind === 'mark' ? <p key={t.id} class="ph-mark">{t.text}</p>
              : t.kind === 'steps' ? <Steps key={t.id} items={t.items} live={state === 'working' && i === rows.length - 1} />
              : t.item.role === 'user' ? <div key={t.id} class="ph-you">{t.item.text}</div>
              : <div key={t.id} class="o-m-agent ph-agent"><Prose text={t.item.text ?? ''} /></div>)}
            {state === 'working' && rows[rows.length - 1]?.kind !== 'steps' && <p class="ph-steps"><Icon name="spin" class="o-spin" />Working</p>}
            {block && entry?.state === 'waiting' && (
              <div class="ph-block"><Icon name="info" /><span>{blockText(block)}</span><button type="button" class="ph-txt" onClick={() => { toolsSheetOpen.value = true }}>Tools</button></div>
            )}
            {entry && asking && <PromptCard project={project} sessionDir={sessionDir} entry={entry} />}
          </>}
        </main>
      </Place>
      <MoreSheet project={project} sessionDir={sessionDir} session={session} canReply={claude && mode === 'reply'} live={Boolean(entry)} watched={watched} unread={unread} />
      {claude && session && <ToolsSheet session={session} state={entry?.state ?? null} />}
      <UpdatesSheet project={project} sessionDir={sessionDir} live={!!entry && entry.state !== 'exited'} />
    </div>
  )
}
