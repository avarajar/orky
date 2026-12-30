import { type FunctionComponent } from 'preact'
import { useEffect, useMemo, useState } from 'preact/hooks'
import { showToast } from '@forge-dev/ui'
import { ago, gist } from '../config/words.js'
import { AgentScreenButton, AnswerButtons, askTitle } from '../shell/Ask.js'
import { Icon } from '../shell/Icon.js'
import { noteAsk } from '../shell/keys.js'
import { Glyph } from '../shell/pieces.js'
import { conversations, NO_PROJECT, sending, type SessionView, clock } from '../state/live.js'
import { addDecision, pages } from '../state/projectPages.js'
import { Prose } from './Prose.js'
import { isRunning, startAgent } from './run.js'
import { rowsOf, stepsLine, stepText } from './conversation.js'
import { type ConversationItem } from '../config/conversation.js'

export const StartAgain: FunctionComponent<{ s: SessionView }> = ({ s }) => {
  const on = isRunning(s.id)
  return (
    <button type="button" class="o-btn o-main" data-k="resume" disabled={on} onClick={() => { void startAgent(s) }}>
      {on ? 'Opening' : s.archived ? 'Reopen it' : 'Open it again'}
    </button>
  )
}

const Empty: FunctionComponent<{ s: SessionView }> = ({ s }) => (
  <div class="o-none">
    <p>{s.live ? 'Orky has no text of this conversation yet. The agent’s own screen has it.'
      : s.archived ? 'This session is done. Its conversation is not kept here.'
      : 'This session is paused. Its conversation comes back when you open it again.'}</p>
    <div class="o-acts">{s.live ? <AgentScreenButton s={s} main label="Show its screen" /> : <StartAgain s={s} />}</div>
  </div>
)

const Steps: FunctionComponent<{ items: ConversationItem[]; live: boolean }> = ({ items, live }) => {
  const [open, setOpen] = useState(false)
  const text = stepsLine(items, live)
  const spin = live && <Icon name="spin" class="o-spin" />
  if (items.length === 1) return <div class="o-m-tools">{spin}<span class="o-one">{text}</span></div>
  return (
    <div class="o-m-tools o-many">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>{spin}{text}</button>
      {open && <ol class="o-steps">{items.map(i => <li key={i.id}>{stepText(i.tool, i.target)}</li>)}</ol>}
    </div>
  )
}

const Ask: FunctionComponent<{ s: SessionView }> = ({ s }) => {
  const ask = s.ask
  const signature = ask ? `${s.id} ${s.at} ${ask.question} ${ask.command}` : ''
  useEffect(() => { if (signature) noteAsk(signature) }, [signature])
  if (!ask) return null
  const well = s.state === 'permission' ? ask.detail || ask.command : ''
  const list = ask.prompt?.menu && !ask.prompt.menu.multi
  return (
    <section class="o-ask" aria-label={s.state === 'permission' ? 'Permission' : 'Question'}>
      <div class="o-hd"><Glyph state={s.state} said /><span>{askTitle(s)}</span></div>
      {well && <pre class="o-well" tabIndex={0}>{well}</pre>}
      <div class={list ? 'o-choices' : 'o-acts'}><AnswerButtons s={s} /></div>
    </section>
  )
}

// what it settled on goes to the project's page in one press
const Keep: FunctionComponent<{ s: SessionView; text: string }> = ({ s, text }) => {
  const said = useMemo(() => gist(text).text, [text])
  if (!said || s.project === NO_PROJECT) return null
  if (pages.value[s.project]?.page.decisions.some(d => d.text === said)) return <span>Kept on the project page</span>
  const keep = async () => {
    const ok = await addDecision(s.project, { text: said, from: s.title, sessionDir: s.dir })
    if (ok) showToast('Kept on the project page', 'success')
    else showToast('The project page could not be read, so nothing was kept', 'error')
  }
  return <button type="button" onClick={() => { void keep() }}>Keep as a decision</button>
}

export const Talk: FunctionComponent<{ s: SessionView }> = ({ s }) => {
  const items = conversations.value[s.id]
  const waiting = sending.value[s.id] ?? []
  if (items === undefined) return <div class="o-talk"><p class="o-lead" role="status">Reading the conversation</p></div>

  // the step that waits for an answer has not run: the card below shows it
  const said = items ?? []
  const rows = rowsOf(s.ask && said[said.length - 1]?.role === 'tool' ? said.slice(0, -1) : said, Date.now())
  const last = rows[rows.length - 1]
  const lastSaid = [...rows].reverse().find(r => r.kind === 'said' && r.item.role === 'agent')
  const working = s.state === 'working'
  return (
    <div class="o-talk" role="log" aria-label="Conversation">
      {rows.length === 0 && waiting.length === 0 && <Empty s={s} />}
      {rows.map((r) => {
        if (r.kind === 'mark') return <p key={r.id} class="o-day">{r.text}</p>
        if (r.kind === 'steps') return <Steps key={r.id} items={r.items} live={working && r === last && !waiting.length} />
        const { text = '', role, at } = r.item
        if (role === 'user') return <div key={r.id} class="o-m-you"><span class="o-sr">You: </span>{text}</div>
        return (
          <div key={r.id} class={`o-m-agent ${r === lastSaid ? 'o-last' : ''}`}>
            <Prose text={text} />
            <div class="o-under">
              {at !== null && <time dateTime={new Date(at).toISOString()} title={new Date(at).toLocaleString('en-GB')}>{ago(at, clock.value)}</time>}
              <Keep s={s} text={text} />
            </div>
          </div>
        )
      })}
      {waiting.map(p => <div key={p.at} class="o-m-you o-sent"><span class="o-sr">Sending: </span>{p.text}</div>)}
      {working && (last?.kind !== 'steps' || waiting.length > 0) && <div class="o-m-tools"><Icon name="spin" class="o-spin" /><span class="o-one">{s.says}</span></div>}
      {s.state === 'error' && <div class="o-m-tools o-stopped"><Glyph state="error" /><span class="o-one">It stopped on an error</span><AgentScreenButton s={s} label="Show its screen" /></div>}
      {rows.length > 0 && !s.live && <div class="o-again"><p>{s.archived ? 'This session is done.' : isRunning(s.id) ? 'Picking it up where it was.' : 'It is paused. A reply picks it up again.'}</p><StartAgain s={s} /></div>}
      <Ask s={s} />
    </div>
  )
}
