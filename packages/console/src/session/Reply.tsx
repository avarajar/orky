import { type FunctionComponent } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { VoiceButton } from '../components/VoiceButton.js'
import { plural } from '../config/words.js'
import { AgentScreenButton } from '../shell/Ask.js'
import { Icon } from '../shell/Icon.js'
import { Growing } from '../shell/pieces.js'
import { act, draftOf, interrupt, isBusy, pasted, replyKey, say, setDraft } from '../state/actions.js'
import type { SessionView } from '../state/live.js'
import { back, focusKey, paneOf, small } from '../state/nav.js'
import { commandsOf, loadCommands } from './commands.js'
import { addToReply } from './run.js'
import { contextNote, matchCommands } from './conversation.js'

// it lands where Send was, so the second click of a double click must not stop what the first one sent
const SETTLE_MS = 500
const StopTurn: FunctionComponent<{ s: SessionView }> = ({ s }) => {
  const since = useRef(Date.now())
  const busy = isBusy(`interrupt ${s.id}`)
  const stop = () => {
    if (Date.now() - since.current < SETTLE_MS) return
    void act(`interrupt ${s.id}`, () => interrupt(s.id))
    focusKey('reply')
  }
  return (
    <button type="button" class="o-send o-halt" data-k="halt" aria-label={busy ? 'Stopping' : 'Stop this turn'} title={busy ? 'Stopping' : 'Stop this turn. The session stays open'} aria-disabled={busy} onClick={stop}>
      <Icon name={busy ? 'spin' : 'halt'} class={busy ? 'o-spin' : ''} />
    </button>
  )
}

export const Reply: FunctionComponent<{ s: SessionView }> = ({ s }) => {
  const key = replyKey(s.id)
  const { text } = draftOf(key)
  const busy = isBusy(`say ${s.id}`)
  const [at, setAt] = useState(0)
  const [shut, setShut] = useState(false)
  const slash = text.startsWith('/')
  useEffect(() => { if (slash) loadCommands() }, [slash])
  const found = slash && !shut ? matchCommands(text, commandsOf(s)) : []
  const picked = found[Math.min(at, found.length - 1)]
  // Enter never swaps a typed command for one that only contains it
  const completes = Boolean(picked) && picked.name !== text.trim() && (at > 0 || picked.name.startsWith(text.trim()))
  const list = `commands-${s.dir}`

  const box = useRef<HTMLDivElement>(null)
  // opening a session puts the caret in its reply, unless keys 1 to 3, Space or its agent's screen need them
  useLayoutEffect(() => {
    const pane = paneOf(s.id)
    if (small.value || s.ask || back.value || (pane.open && pane.name === 'agent')) return
    const field = box.current?.querySelector('textarea')
    if (!field) return
    field.focus({ preventScroll: true })
    field.setSelectionRange(field.value.length, field.value.length)
    field.dataset.arrived = ''
  }, [])
  const settle = (e: Event) => { delete (e.currentTarget as HTMLElement).querySelector('textarea')?.dataset.arrived }

  const write = (value: string) => { setDraft(key, { text: value }); setAt(0); setShut(false) }
  const complete = (name: string) => { write(`${name} `); focusKey('reply') }
  const send = async () => {
    const value = text.trim()
    if (!value || busy) return focusKey('reply')
    write('')
    focusKey('reply')
    const ok = await act(`say ${s.id}`, async () => { await say(s.id, value); return true }, value.startsWith('/') ? `Sent ${value.split(/\s/)[0]}` : undefined)
    if (ok) return
    const since = draftOf(key).text
    setDraft(key, { text: since ? `${value}\n${since}` : value })
  }
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.isComposing) return
    if (picked && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault()
      setAt((Math.min(at, found.length - 1) + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length)
    } else if (picked && (e.key === 'Tab' || (e.key === 'Enter' && completes)) && !e.shiftKey) {
      e.preventDefault()
      complete(picked.name)
    } else if (picked && e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      setShut(true)
    } else if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void send()
    }
  }

  const hint = busy ? 'Sending' : s.ask ? 'It waits for the answer above' : !s.live ? 'Write to pick it up again' : s.state === 'question' ? 'Answer in your own words' : `Reply to ${s.harnessName}`
  const note = contextNote(s.context)
  const held = pasted.value[s.id] ?? 0
  return (
    <>
      {held > 0 && (
        <div class="o-rnote" role="status">
          <span>{plural(held, 'update')} in its prompt. Your reply sends {held === 1 ? 'it' : 'them'} too.</span>
          <AgentScreenButton s={s} label="Show its screen" />
        </div>
      )}
      {note && <div class="o-rnote"><span>{note}</span></div>}
      <div class="o-comp o-reply" ref={box} onInput={settle} onPointerDown={settle} onKeyDown={(e) => { if (!['Meta', 'Control', 'Alt', 'Shift'].includes(e.key) && !e.metaKey && !e.ctrlKey) settle(e) }}>
        {picked && (
          <ul class="o-cmds" id={list} role="listbox" aria-label="Commands">
            {found.map((c, i) => (
              <li key={c.name} id={`${list}-${i}`} role="option" aria-selected={c === picked} class={c === picked ? 'o-on' : ''} onMouseDown={(e) => { e.preventDefault(); complete(c.name) }}>
                <span class="o-mono">{c.name}</span><small>{c.about}</small>
              </li>
            ))}
          </ul>
        )}
        <div class="o-line">
          <Growing
            k="reply" value={text} label="Reply" placeholder={hint} onText={write} onKeyDown={onKeyDown}
            aria-autocomplete="list" aria-controls={picked ? list : undefined} aria-activedescendant={picked ? `${list}-${found.indexOf(picked)}` : undefined}
          />
          <span class="o-rmic"><VoiceButton tone="field" target="the reply" onText={(said) => { addToReply(s.id, said); focusKey('reply') }} /></span>
          <button type="button" class={`o-send ${text.trim() ? 'o-ready' : ''}`} data-k="send" aria-label="Send" title="Send (Enter)" disabled={busy} onClick={() => { void send() }}><Icon name="up" /></button>
          {s.live && s.state === 'working' && s.harness === 'claude' && <StopTurn s={s} />}
        </div>
      </div>
    </>
  )
}
