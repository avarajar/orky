import type { FunctionComponent } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { getHarnessStyle, getTypeStyle, projectOf, sessionKey, sessionLabel, stateLabel } from '../config/types.js'
import { useNow } from '../hooks/useNow.js'
import { useDictation } from '../hooks/useDictation.js'
import { appendText } from '../config/voice.js'
import { phoneFetch, screenPath } from './phoneApi.js'
import { goBack, navigate } from './nav.js'
import { composerMode, mergeConversation, phoneSections, shortWait, type ConversationItem, type PhoneCard } from './config.js'
import { answerPermission, conversationUrl, openRemoteControl, phoneSpaces, phoneStates, resumeSession, sendReply, watchPhoneData } from './store.js'
import { MicIcon } from './NewTaskSheet.js'
import { ToolsSheet, toolsSheetOpen } from './ToolsSheet.js'
import { blockText, toolBlock } from './config.js'
import { loadTools, phoneTools } from './store.js'

const POLL_MS = 2000

type Loaded = { kind: 'loading' } | { kind: 'items' } | { kind: 'none'; error: string }

const Bubble: FunctionComponent<{ item: ConversationItem }> = ({ item }) => {
  if (item.role === 'tool') return <div class="ph-toolline">{item.tool} <b>{item.target ?? ''}</b></div>
  return <div class={item.role === 'user' ? 'ph-msg u' : 'ph-msg a'}>{item.text}</div>
}

const PermissionCard: FunctionComponent<{ project: string; sessionDir: string; tool?: string; target?: string }> = ({ project, sessionDir, tool, target }) => {
  const [busy, setBusy] = useState(false)
  const answer = async (a: 'allow' | 'deny' | 'allow-session') => {
    setBusy(true)
    try { await answerPermission(project, sessionDir, a) } finally { setBusy(false) }
  }
  return (
    <div class="ph-permcard">
      <div class="ph-permcard-h">Wants to use {tool ?? 'a tool'}</div>
      {target && <pre>{target}</pre>}
      <div class="ph-acts" style={{ flexWrap: 'wrap' }}>
        <button class="ph-btn ok" disabled={busy} onClick={() => answer('allow')}>Allow</button>
        <button class="ph-btn" disabled={busy} onClick={() => answer('deny')}>Deny</button>
        <button class="ph-btn ghost" style={{ flexBasis: '100%', height: '36px', lineHeight: '36px', fontSize: '12.5px' }} disabled={busy} onClick={() => answer('allow-session')}>Allow and don't ask again</button>
      </div>
    </div>
  )
}

const Composer: FunctionComponent<{ project: string; sessionDir: string; blocked: boolean }> = ({ project, sessionDir, blocked }) => {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const dictation = useDictation((heard) => setText(t => appendText(t, heard)))
  const send = async () => {
    const value = text.trim()
    if (!value) return
    setBusy(true)
    try { if (await sendReply(project, sessionDir, value)) setText('') } finally { setBusy(false) }
  }
  const { phase } = dictation
  return (
    <div class="ph-composer">
      <textarea
        class="ph-input"
        rows={1}
        placeholder={blocked ? 'Answer the permission first' : 'Reply to the agent…'}
        disabled={blocked}
        value={text}
        onInput={e => setText((e.currentTarget as HTMLTextAreaElement).value)}
      />
      <button
        class={phase === 'recording' ? 'ph-mic sm rec' : 'ph-mic sm'}
        aria-label={phase === 'recording' ? 'Stop' : 'Dictate'}
        disabled={blocked || phase === 'opening' || phase === 'transcribing'}
        onClick={() => phase === 'recording' ? dictation.stop() : void dictation.start()}
      ><MicIcon /></button>
      <button class="ph-send" aria-label="Send" disabled={blocked || busy || !text.trim()} onClick={send}>➤</button>
    </div>
  )
}

// One session on the phone: its Claude Code conversation, what it asks, and a box to answer it
export const Conversation: FunctionComponent<{ project: string; sessionDir: string }> = ({ project, sessionDir }) => {
  useEffect(() => watchPhoneData(), [])
  const now = useNow()
  const [items, setItems] = useState<ConversationItem[]>([])
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' })
  const [handing, setHanding] = useState(false)
  const [resuming, setResuming] = useState(false)
  const cursor = useRef<string | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)

  const session = (phoneSpaces.value ?? []).find(s => s.project === project && s.sessionDir === sessionDir)
  const key = session ? sessionKey(session) : `${project}::${sessionDir}`
  const entry = phoneStates.value[key]
  const harness = session?.harness
  const claude = (harness ?? 'claude') === 'claude'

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
    pinned.current = true
    setItems([])
    setLoaded({ kind: 'loading' })
    void load()
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void load() }, POLL_MS)
    return () => clearInterval(timer)
  }, [project, sessionDir, claude])

  useEffect(() => {
    const el = box.current
    if (el && pinned.current) el.scrollTop = el.scrollHeight
  }, [items, entry?.state])

  const card: PhoneCard | null = session ? (() => {
    const { needs, working, idleToday } = phoneSections([session], phoneStates.value, now)
    return needs[0] ?? working[0] ?? idleToday[0] ?? null
  })() : null
  const mode = card ? composerMode(card, harness) : entry && entry.state !== 'exited' ? (claude ? 'reply' : 'readonly') : (claude ? 'resume' : 'readonly')

  const facts = [
    session ? getTypeStyle(session.type).label : null,
    session ? projectOf(session) : project,
    harness ? getHarnessStyle(harness).label : null,
    entry ? `${stateLabel(entry)} ${shortWait(now - entry.since)}` : null,
  ].filter(Boolean).join(' · ')

  useEffect(() => { if (session && claude && entry?.state === 'waiting') void loadTools(session) }, [key, entry?.since])
  const loadedTools = phoneTools.value[key]
  const block = loadedTools ? toolBlock(loadedTools.tools, loadedTools.mcps) : null

  const handOff = async () => {
    setHanding(true)
    try {
      const rc = await openRemoteControl(project, sessionDir)
      if (rc) window.open(rc.url, '_blank', 'noopener')
    } finally { setHanding(false) }
  }

  const resume = async () => {
    setResuming(true)
    try { await resumeSession(project, sessionDir) } finally { setResuming(false) }
  }

  return (
    <div class="ph-view">
      <header class="ph-chathdr">
        <button class="ph-back" aria-label="Back" onClick={goBack}>‹</button>
        <div class="ph-ti">
          <b>{session ? sessionLabel(session) : sessionDir}</b>
          <span>{facts}</span>
        </div>
        {claude && mode === 'reply' && <button class="ph-more" onClick={() => { toolsSheetOpen.value = true }}>Tools</button>}
        <button class="ph-more" onClick={() => navigate(screenPath(project, sessionDir))}>Screen</button>
      </header>
      {claude && mode === 'reply' && (
        <div class="ph-handoff">
          <span>Need the whole terminal? Continue it in the Claude app{session?.account ? ` signed in as ${session.account}` : ''}.</span>
          <button class="ph-btn" style={{ flex: 'none', padding: '0 12px', height: '34px', lineHeight: '34px', fontSize: '13px' }} disabled={handing} onClick={handOff}>{handing ? 'Opening…' : 'Open in Claude'}</button>
        </div>
      )}
      <div class="ph-scroll" ref={box} onScroll={e => {
        const el = e.currentTarget as HTMLDivElement
        pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
      }}>
        {!claude ? (
          <div class="ph-screen-note"><p>The conversation is shown for Claude Code sessions. The Screen button shows this one's terminal.</p></div>
        ) : loaded.kind === 'loading' ? (
          <div class="ph-empty">Reading the conversation…</div>
        ) : loaded.kind === 'none' ? (
          <div class="ph-screen-note"><p>{loaded.error}</p></div>
        ) : (
          <div class="ph-msgs">
            {items.map(item => <Bubble key={item.id} item={item} />)}
            {entry?.state === 'working' && <div class="ph-typing" aria-label="Working"><i /><i /><i /></div>}
            {block && entry?.state === 'waiting' && (
              <div class="ph-permcard" style={{ '--state-perm': 'var(--purple)' }}>
                <div class="ph-permcard-h">{blockText(block)}</div>
                <div class="ph-acts"><button class="ph-btn" onClick={() => { toolsSheetOpen.value = true }}>Tools</button></div>
              </div>
            )}
            {entry?.state === 'permission' && <PermissionCard project={project} sessionDir={sessionDir} tool={entry.permission?.tool} target={entry.permission?.target} />}
          </div>
        )}
      </div>
      {mode === 'reply' && <Composer project={project} sessionDir={sessionDir} blocked={entry?.state === 'permission'} />}
      {claude && session && <ToolsSheet session={session} state={entry?.state ?? null} />}
      {mode === 'resume' && (
        <div class="ph-composer" style={{ justifyContent: 'center' }}>
          <button class="ph-btn primary" disabled={resuming} onClick={resume}>{resuming ? 'Resuming…' : 'Resume on the Mac'}</button>
        </div>
      )}
    </div>
  )
}
