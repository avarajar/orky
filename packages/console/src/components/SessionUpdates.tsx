import { type FunctionComponent } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import type { SourceStatus, StoredUpdate, UpdateSource } from '@forge-dev/core'
import { SOURCE_NAMES, VERDICT_WORDS, groupUpdates, lastChecked, sourceFacts, type SourceFacts } from '../config/updates.js'
import { ago, plural } from '../config/words.js'
import { isTypingTarget } from '../config/lane.js'
import { parseLineDiff } from '../session/gitText.js'
import { Prose } from '../session/Prose.js'
import { showReply } from '../session/run.js'
import { Icon } from '../shell/Icon.js'
import { Kbd } from '../shell/pieces.js'
import { act, checkUpdates, isBusy, markSeen, sendUpdate } from '../state/actions.js'
import { updateViews, type SessionView, clock } from '../state/live.js'
import { CONNECTORS_URL } from '../config/mcps.js'

const MARKS: Record<UpdateSource, preact.JSX.Element> = {
  github: <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 .3a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2c-3.3.7-4-1.6-4-1.6-.6-1.4-1.4-1.8-1.4-1.8-1-.7.1-.7.1-.7 1.2.1 1.9 1.2 1.9 1.2 1 1.8 2.8 1.3 3.5 1 0-.8.4-1.3.7-1.6-2.7-.3-5.5-1.3-5.5-6 0-1.2.5-2.3 1.3-3.1-.2-.4-.6-1.6.1-3.2 0 0 1-.3 3.3 1.2a11.5 11.5 0 0 1 6 0C17.3 4.7 18.3 5 18.3 5c.7 1.6.2 2.8.1 3.2.8.8 1.3 1.9 1.3 3.1 0 4.7-2.8 5.7-5.5 6 .4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6A12 12 0 0 0 12 .3" /></svg>,
  linear: <svg viewBox="0 0 100 100" aria-hidden="true"><path fill="currentColor" d="M1.2 61.5c-.2-.9.9-1.5 1.6-.9l36.5 36.5c.7.7.1 1.8-.9 1.6C20 94.5 5.5 80 1.2 61.5ZM0 46.9c0 .3.1.6.3.8l52 52c.2.2.5.3.8.3 2.4-.1 4.7-.5 7-.9.8-.2 1-1.1.5-1.6L2.6 39.4c-.6-.5-1.5-.3-1.7.5-.4 2.3-.8 4.6-.9 7ZM4.2 29.7c-.2.4-.1.8.2 1.1l64.8 64.8c.3.3.7.4 1.1.2 1.8-.8 3.5-1.7 5.2-2.7.6-.3.6-1.1.2-1.5L8.4 24.3c-.5-.5-1.2-.4-1.5.2-1 1.7-1.9 3.4-2.7 5.2ZM12.7 18.1c-.4-.4-.4-1 0-1.4C21.8 6.5 35.1 0 50 0c27.6 0 50 22.4 50 50 0 14.8-6.5 28.2-16.7 37.3-.4.3-1 .3-1.4 0L12.7 18.1Z" /></svg>,
  notion: <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="2.5" width="19" height="19" rx="3.5" fill="none" stroke="currentColor" stroke-width="1.8" /><path d="M8 17V7.2h1.2l5.6 7.6V7h1.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" /></svg>,
}

export const SourceMark: FunctionComponent<{ source: UpdateSource }> = ({ source }) => <span class={`o-src o-m-${source}`}>{MARKS[source]}</span>


const Source: FunctionComponent<{ s: SessionView; facts: SourceFacts }> = ({ s, facts: { source, total, lastAt } }) => {
  const broken = source.state !== 'ok'
  const about = [source.title, total ? `${plural(total, 'comment')}${lastAt ? `, last ${ago(Date.parse(lastAt), clock.value)}` : ''}` : source.title ? 'no comments yet' : 'No comments yet'].filter(Boolean).join(', ')
  const said = source.snapshot?.status ?? (source.verdict ? VERDICT_WORDS[source.verdict] : '')
  // claude.ai is where a connector signs in; it is read again once you are back
  const reconnect = () => {
    open(CONNECTORS_URL, '_blank', 'noopener')
    addEventListener('focus', () => { void checkUpdates(s.id).catch(() => {}) }, { once: true })
  }
  return (
    <div class="o-srow">
      <SourceMark source={source.source} />
      <div>
        <b><a href={source.url} target="_blank" rel="noopener noreferrer"><span class="o-sr">{SOURCE_NAMES[source.source]} </span>{source.where}</a></b>
        {broken ? <small class="o-bad">{source.detail ?? 'It cannot be read right now'}</small> : <small>{about}</small>}
      </div>
      {fixable(source) ? <button type="button" class="o-btn" onClick={reconnect}>Reconnect</button> : said && <span class="o-stt">{said}</span>}
    </div>
  )
}

const fixable = (source: SourceStatus) => source.state === 'needs_auth' || source.state === 'no_connector'

const did = (u: StoredUpdate): string => {
  if (u.kind === 'status' || u.kind === 'title') return 'changed'
  if (u.kind === 'edit') return 'edited'
  return u.excerpt ? 'commented on the code' : 'commented'
}

const DIFF_CLASS = { '+': 'o-add', '-': 'o-del', '': '' }

const Update: FunctionComponent<{ s: SessionView; u: StoredUpdate; focused: boolean; onFocus?: () => void; onSend?: () => void; onSeen?: () => void }> = ({ s, u, focused, onFocus, onSend, onSeen }) => {
  const fresh = u.state === 'new'
  const ref = useRef<HTMLElement>(null)
  const where = `${SOURCE_NAMES[u.source]}, ${u.where}${u.edited ? ', edited' : ''}`
  const busy = isBusy(`updates ${s.id}`)
  return (
    <article class={`o-up ${fresh ? '' : 'o-was'}`} ref={ref} data-up={u.id} tabIndex={fresh ? (focused ? 0 : -1) : undefined} aria-label={`${u.author} ${did(u)} in ${u.where}`} onFocus={onFocus}>
      <div class="o-uh">
        <SourceMark source={u.source} />
        <p><b>{u.author}</b> {did(u)}</p>
        {u.at && <time class="o-age" dateTime={u.at} title={new Date(u.at).toLocaleString('en-GB')}>{ago(Date.parse(u.at), clock.value)}</time>}
      </div>
      <p class="o-uw">{u.url ? <a href={u.url} target="_blank" rel="noopener noreferrer">{where}</a> : where}{u.context && !u.excerpt && `, on “${u.context}”`}</p>
      {u.excerpt && (
        <div class="o-code">
          <p class="o-cf"><span>{u.excerpt.path}</span><span>line {u.excerpt.line}</span></p>
          {u.excerpt.lines.map(l => <div key={l.n} class={l.n === u.excerpt!.line ? 'o-at' : ''}>{l.n} {l.text}</div>)}
        </div>
      )}
      {u.kind === 'edit'
        ? <div class="o-code o-txtd">{parseLineDiff(u.body).map((l, i) => <div key={i} class={DIFF_CLASS[l.mark]}>{l.mark && <><span class="o-sr">{l.mark === '+' ? 'Added: ' : 'Removed: '}</span><span aria-hidden="true">{l.mark} </span></>}{l.text}</div>)}</div>
        : <div class="o-ub"><Prose text={u.body} /></div>}
      {fresh && (
        <div class="o-acts">
          <button type="button" class="o-btn" aria-keyshortcuts="S" disabled={busy} title={`Paste it into ${s.harnessName}’s prompt, without sending it`} onClick={onSend}>Send to agent<Kbd>S</Kbd></button>
          <button type="button" class="o-btn o-bare" aria-keyshortcuts="E" disabled={busy} onClick={onSeen}>Seen<Kbd>E</Kbd></button>
        </div>
      )}
    </article>
  )
}

const EARLIER_MAX = 40

// what happened on the ticket, page and pull requests; nothing reaches the agent until you send it
export const UpdatesPane: FunctionComponent<{ s: SessionView }> = ({ s }) => {
  const view = updateViews.value[s.id] ?? null
  const box = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState(0)
  const { fresh, earlier } = groupUpdates(view)
  const facts = sourceFacts(view)
  const index = Math.min(at, Math.max(0, fresh.length - 1))
  const checking = isBusy(`check ${s.id}`)
  const checked = lastChecked(view)
  const key = `updates ${s.id}`

  const focusAt = (i: number) => {
    setAt(i)
    box.current?.querySelector<HTMLElement>(`[data-up="${CSS.escape(fresh[i]?.id ?? '')}"]`)?.focus()
  }
  // the next one takes the keys when this one leaves
  const after = (i: number) => setTimeout(() => { if (document.activeElement === document.body) box.current?.querySelectorAll<HTMLElement>('.o-up:not(.o-was)')[Math.max(0, i - (i >= fresh.length - 1 ? 1 : 0))]?.focus() })
  const seen = (i: number) => { void act(key, () => markSeen(s.id, [fresh[i].id])).then(() => after(i)) }
  const send = (i: number) => {
    void act(key, async () => { await sendUpdate(s.id, fresh[i].id); return true }, s.harness === 'claude' ? undefined : 'Pasted. Press Enter on its screen to send it')
      .then((ok) => { if (ok && s.harness === 'claude') showReply(s.id) })
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || !fresh.length || isTypingTarget(e.target) || document.querySelector('[aria-modal="true"]')) return
      const inside = box.current?.contains(document.activeElement) ?? false
      const k = e.key.toLowerCase()
      const run = k === 's' && !e.repeat ? () => send(index) : k === 'e' && !e.repeat ? () => seen(index)
        : inside && (k === 'j' || k === 'arrowdown') ? () => focusAt(Math.min(index + 1, fresh.length - 1))
        : inside && (k === 'k' || k === 'arrowup') ? () => focusAt(Math.max(index - 1, 0)) : null
      if (!run) return
      e.preventDefault()
      run()
    }
    addEventListener('keydown', onKey, true)
    return () => removeEventListener('keydown', onKey, true)
  })

  return (
    <div ref={box}>
      <div class="o-uptop">
        <div>
          <p class="o-sumline" role="status">{!view ? 'Reading' : fresh.length ? `${fresh.length} new` : 'Nothing new'}</p>
          <p class="o-sub">{checking ? 'Checking now' : checked ? `Checked ${ago(Date.parse(checked), clock.value) === 'now' ? 'just now' : `${ago(Date.parse(checked), clock.value)} ago`}` : 'Not checked yet'}</p>
        </div>
        <button type="button" class="o-btn" data-k="checknow" disabled={checking} onClick={() => { void act(`check ${s.id}`, () => checkUpdates(s.id)) }}>{checking && <Icon name="spin" class="o-spin" />}Check now</button>
      </div>
      {facts.length > 0 && <div class="o-group">{facts.map(f => <Source key={f.source.key} s={s} facts={f} />)}</div>}
      {view && !facts.length && <p class="o-sub">Its ticket and pull requests show up here once it has them.</p>}
      {fresh.length > 0 && (
        <div class="o-ups">
          {fresh.map((u, i) => <Update key={u.id} s={s} u={u} focused={i === index} onFocus={() => setAt(i)} onSend={() => send(i)} onSeen={() => seen(i)} />)}
          {fresh.length > 1 && <button type="button" class="o-txt o-allseen" disabled={isBusy(key)} onClick={() => { void act(key, () => markSeen(s.id)) }}>Mark all as seen</button>}
        </div>
      )}
      {earlier.length > 0 && (
        <details class="o-ups o-older" open={!fresh.length}>
          <summary>Earlier, {earlier.length}</summary>
          {earlier.slice(0, EARLIER_MAX).map(u => <Update key={u.id} s={s} u={u} focused={false} />)}
        </details>
      )}
    </div>
  )
}
