import { type FunctionComponent } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { Drawer, showToast } from '@forge-dev/ui'
import type { SourceStatus, StoredUpdate, UpdateSource, UpdatesView } from '@forge-dev/core'
import { errorText } from '../config/api.js'
import { shortAgo } from '../config/types.js'
import { isTypingTarget } from '../config/lane.js'
import {
  SOURCE_CLASS, SOURCE_NAMES, VERDICT_WORDS, avatarHue, figureTone, groupUpdates, initials, lastChecked,
  sourceFacts, sourceProblem, summaryLine, updateTitle, type SourceFacts,
} from '../config/updates.js'
import { Side } from './Side.js'
import { Key } from './Key.js'
import { ticketStatuses, updateCounts, type SessionUpdatesState } from '../hooks/useSessionUpdates.js'

// the services' own marks, drawn in currentColor so the source block sets their colour
export const SourceMark: FunctionComponent<{ source: UpdateSource }> = ({ source }) => {
  if (source === 'github') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 .3a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2c-3.3.7-4-1.6-4-1.6-.6-1.4-1.4-1.8-1.4-1.8-1-.7.1-.7.1-.7 1.2.1 1.9 1.2 1.9 1.2 1 1.8 2.8 1.3 3.5 1 0-.8.4-1.3.7-1.6-2.7-.3-5.5-1.3-5.5-6 0-1.2.5-2.3 1.3-3.1-.2-.4-.6-1.6.1-3.2 0 0 1-.3 3.3 1.2a11.5 11.5 0 0 1 6 0C17.3 4.7 18.3 5 18.3 5c.7 1.6.2 2.8.1 3.2.8.8 1.3 1.9 1.3 3.1 0 4.7-2.8 5.7-5.5 6 .4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6A12 12 0 0 0 12 .3" /></svg>
    )
  }
  if (source === 'linear') {
    return (
      <svg viewBox="0 0 100 100" aria-hidden="true"><path fill="currentColor" d="M1.2 61.5c-.2-.9.9-1.5 1.6-.9l36.5 36.5c.7.7.1 1.8-.9 1.6C20 94.5 5.5 80 1.2 61.5ZM0 46.9c0 .3.1.6.3.8l52 52c.2.2.5.3.8.3 2.4-.1 4.7-.5 7-.9.8-.2 1-1.1.5-1.6L2.6 39.4c-.6-.5-1.5-.3-1.7.5-.4 2.3-.8 4.6-.9 7ZM4.2 29.7c-.2.4-.1.8.2 1.1l64.8 64.8c.3.3.7.4 1.1.2 1.8-.8 3.5-1.7 5.2-2.7.6-.3.6-1.1.2-1.5L8.4 24.3c-.5-.5-1.2-.4-1.5.2-1 1.7-1.9 3.4-2.7 5.2ZM12.7 18.1c-.4-.4-.4-1 0-1.4C21.8 6.5 35.1 0 50 0c27.6 0 50 22.4 50 50 0 14.8-6.5 28.2-16.7 37.3-.4.3-1 .3-1.4 0L12.7 18.1Z" /></svg>
    )
  }
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="2.5" width="19" height="19" rx="3.5" fill="#fff" stroke="#191919" stroke-width="1.8" /><path d="M8 17V7.2h1.2l5.6 7.6V7h1.4" fill="none" stroke="#191919" stroke-width="2" stroke-linejoin="round" /></svg>
  )
}

const icon = (name: string, size = 14) => <span class={name} aria-hidden="true" style={{ display: 'inline-block', flex: 'none', width: `${size}px`, height: `${size}px` }} />

const textButton = { border: 0, background: 'none', padding: 0, cursor: 'pointer', color: 'var(--ink-2)', fontSize: '12.5px' }

// the unread count of one session, for rows, lane cards and tabs
export const UpdatesPill: FunctionComponent<{ sessionKey: string }> = ({ sessionKey }) => {
  const n = updateCounts.value[sessionKey] ?? 0
  if (n === 0) return null
  return (
    <span
      class="mono inline-flex items-center shrink-0"
      style={{ gap: '4px', height: '18px', padding: '0 7px', borderRadius: 'var(--r-pill)', fontSize: '11px', fontWeight: 600, color: 'var(--state-wait)', background: 'color-mix(in srgb, var(--state-wait) 18%, transparent)' }}
      title={`${n} new update${n === 1 ? '' : 's'} on the ticket, page or pull requests`}
      aria-label={`${n} new update${n === 1 ? '' : 's'}`}
    >
      {icon('i-lucide-message-square', 11)}{n}
    </span>
  )
}

// a ticket's status in its service's words, plain: it is a fact, not something to read
const StatusChip: FunctionComponent<{ status: string | undefined }> = ({ status }) =>
  status ? <span class="upd-verdict shrink-0" style={{ paddingLeft: '7px', color: 'var(--ink-2)' }} title={`Ticket status: ${status}`}>{status}</span> : null

// one session's ticket status, for rows and lane cards
export const TicketStatus: FunctionComponent<{ sessionKey: string }> = ({ sessionKey }) => <StatusChip status={ticketStatuses.value[sessionKey]} />

// a pull request's review decision in words, never in amber or red
const VerdictChip: FunctionComponent<{ verdict: SourceStatus['verdict'] }> = ({ verdict }) => {
  if (!verdict) return null
  const look = verdict === 'approved' ? { name: 'i-lucide-check', color: 'var(--green)' }
    : verdict === 'changes_requested' ? { name: 'i-lucide-file-diff', color: 'var(--ink-2)' }
    : { name: 'i-lucide-eye', color: 'var(--ink-3)' }
  return <span class="upd-verdict"><span style={{ color: look.color, display: 'inline-flex' }}>{icon(look.name, 12)}</span>{VERDICT_WORDS[verdict]}</span>
}

// the header figure: the unseen count in an LED well, one tile per source
export const UpdatesFigure: FunctionComponent<{ view: UpdatesView | null; open: boolean; onOpen: () => void }> = ({ view, open, onOpen }) => {
  if (!view || view.sources.length === 0) return null
  const facts = sourceFacts(view)
  const tone = figureTone(view)
  const unseen = facts.reduce((n, f) => n + f.unseen, 0)
  const broken = facts.find(f => f.source.state !== 'ok')
  return (
    <button
      type="button"
      class={`upd-fig ${tone}`}
      aria-haspopup="dialog"
      aria-expanded={open}
      title={`${facts.map(f => `${SOURCE_NAMES[f.source.source]} ${f.source.where}: ${f.source.state !== 'ok' ? "can't be read" : `${f.unseen} new`}`).join(' · ')} (⇧U)`}
      onClick={onOpen}
    >
      <span class="upd-well">
        <span class="led" aria-hidden="true">{unseen > 9 ? '9+' : unseen}</span>
        <span class="upd-tiles" aria-hidden="true">
          {facts.map(f => (
            <span key={f.source.key} class={`upd-tile ${SOURCE_CLASS[f.source.source]}${f.source.state !== 'ok' ? ' err' : f.unseen === 0 ? ' zero' : ''}`}>
              <SourceMark source={f.source.source} />
              {f.source.state !== 'ok' ? <b>!</b> : f.unseen > 0 && <b>{f.unseen}</b>}
            </span>
          ))}
        </span>
      </span>
      <span class="upd-label">
        {tone === 'new' ? <><strong>{unseen} unseen</strong>Updates</>
          : broken ? <span class="bad">{SOURCE_NAMES[broken.source.source]} can't be read</span>
          : 'Updates'}
        {icon('i-lucide-chevron-right', 12)}
      </span>
    </button>
  )
}

// the right panel's Updates: one line that opens the drawer, and while nothing is new the watched sources
export const UpdatesSummary: FunctionComponent<{ view: UpdatesView | null; onOpen: () => void }> = ({ view, onOpen }) => {
  if (!view || view.sources.length === 0) return null
  const tone = figureTone(view)
  const line = summaryLine(view)
  const checked = lastChecked(view)
  return (
    <Side title="Updates" aside={checked ? <span style={{ color: 'var(--ink-3)' }}>checked {shortAgo(checked)} ago</span> : undefined}>
      <button type="button" class={`upd-sum ${tone}`} aria-haspopup="dialog" onClick={onOpen}>
        <span style={{ color: tone === 'new' ? 'var(--state-wait)' : tone === 'err' ? 'var(--state-err)' : 'var(--green)', display: 'inline-flex' }}>
          {icon(tone === 'new' ? 'i-lucide-message-square' : tone === 'err' ? 'i-lucide-triangle-alert' : 'i-lucide-check', 15)}
        </span>
        <span class="flex-1 min-w-0"><strong>{line.lead}</strong>{line.rest}</span>
        {icon('i-lucide-chevron-right', 14)}
      </button>
      {tone === 'quiet' && (
        <ul class="flex flex-col" style={{ gap: '8px', marginTop: '12px', padding: 0, listStyle: 'none' }}>
          {sourceFacts(view).map(f => (
            <li key={f.source.key} class="flex items-center min-w-0" style={{ gap: '8px', fontSize: '12.5px', color: 'var(--ink-2)' }}>
              <span class={`upd-mini ${SOURCE_CLASS[f.source.source]}`}><SourceMark source={f.source.source} /></span>
              <span class="truncate" style={{ color: 'var(--ink)' }}>{f.source.where}</span>
              <StatusChip status={f.source.snapshot?.status} />
              <VerdictChip verdict={f.source.verdict} />
              <span class="flex-1" />
              <span class="shrink-0" style={{ color: 'var(--ink-3)' }}>{f.lastAt ? `${shortAgo(f.lastAt)} ago` : 'no comments yet'}</span>
            </li>
          ))}
        </ul>
      )}
    </Side>
  )
}

// one watched source in the drawer: the service's block, what it is, what it holds
const SourceRow: FunctionComponent<{ facts: SourceFacts; onCheck: () => void }> = ({ facts: f, onCheck }) => {
  const broken = f.source.state !== 'ok'
  const tone = broken ? 'err' : f.unseen > 0 ? 'new' : 'quiet'
  return (
    <li class={`upd-src ${SOURCE_CLASS[f.source.source]} ${tone}`}>
      <span class="blk"><SourceMark source={f.source.source} />{SOURCE_NAMES[f.source.source]}</span>
      <span class="min-w-0" style={{ padding: '8px 0' }}>
        <a href={f.source.url} target="_blank" rel="noopener noreferrer" class="block truncate hover:underline" style={{ font: '600 13.5px/1.25 var(--font)', color: 'var(--ink)' }}>
          {f.source.where}{f.source.title && <span style={{ fontWeight: 400, color: 'var(--ink-3)' }}> {f.source.title}</span>}
        </a>
        {broken ? (
          <span class="block" style={{ marginTop: '4px', fontSize: '12px', lineHeight: 1.35, color: 'var(--ink-2)' }}>
            {f.source.detail ?? "Can't be read right now."}
            <button type="button" class="hover:text-ink" style={{ ...textButton, marginLeft: '8px', color: 'var(--blue-ink)', fontSize: '12px' }} onClick={onCheck}>Check now</button>
          </span>
        ) : (
          <span class="flex flex-wrap items-center" style={{ gap: '3px 8px', marginTop: '4px', fontSize: '12px', color: 'var(--ink-3)' }}>
            <StatusChip status={f.source.snapshot?.status} />
            <VerdictChip verdict={f.source.verdict} />
            {f.total ? `${f.total} comment${f.total === 1 ? '' : 's'} · last ${f.lastAt ? shortAgo(f.lastAt) : '—'} ago` : 'No comments yet'}
          </span>
        )}
      </span>
      {f.unseen > 0 && (
        <span class="flex flex-col items-center" style={{ gap: '3px', fontSize: '11px', color: 'var(--ink-2)' }}>
          <span class="led" style={{ '--lc': 'var(--state-wait)', height: '26px', minWidth: '28px', fontSize: '18px' }}>{f.unseen}</span>new
        </span>
      )}
    </li>
  )
}

// a changed description or page: added lines in green, removed ones struck through, never red
const DiffBlock: FunctionComponent<{ text: string }> = ({ text }) => (
  <div class="upd-snip" style={{ padding: '6px 0' }}>
    {text.split('\n').map((line, i) => {
      const added = line.startsWith('+ '), removed = line.startsWith('- ')
      return (
        <div key={i} class="ln" style={{ gridTemplateColumns: '22px 1fr', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', background: added ? 'color-mix(in srgb, var(--green) 10%, transparent)' : undefined }}>
          <i style={{ color: added ? 'var(--green)' : 'var(--ink-4)' }}>{added ? '+' : removed ? '−' : ''}</i>
          <span style={removed ? { color: 'var(--ink-3)', textDecoration: 'line-through' } : added ? undefined : { color: 'var(--ink-3)' }}>{added || removed ? line.slice(2) : line}</span>
        </div>
      )
    })}
  </div>
)

// the lines a review comment points at, the commented one marked
const Excerpt: FunctionComponent<{ item: StoredUpdate }> = ({ item }) => {
  const ex = item.excerpt
  if (!ex) return null
  return (
    <div class="upd-snip">
      <div class="fn"><span class="truncate">{ex.path}</span><span class="shrink-0">line {ex.line}</span></div>
      {ex.lines.map(l => <div key={l.n} class={`ln${l.n === ex.line ? ' at' : ''}`}><i>{l.n}</i>{l.text}</div>)}
    </div>
  )
}

const UpdateCard: FunctionComponent<{
  item: StoredUpdate; focused: boolean; busy: boolean
  onFocus?: () => void; onSend?: () => void; onSeen?: () => void
}> = ({ item, focused, busy, onFocus, onSend, onSeen }) => {
  const [open, setOpen] = useState(false)
  const fresh = item.state === 'new'
  const change = Boolean(item.kind && item.kind !== 'comment')
  const ref = useRef<HTMLElement>(null)
  useEffect(() => { if (focused && !ref.current?.contains(document.activeElement)) ref.current?.focus() }, [focused])
  const quiet = { fontSize: '13px', color: 'var(--ink-2)' }
  return (
    <li>
      <article
        ref={ref}
        tabIndex={fresh ? (focused ? 0 : -1) : undefined}
        class={`upd-card${focused ? ' focus' : ''}`}
        style={fresh ? undefined : { padding: '10px 14px', gap: '6px', background: 'var(--well)' }}
        aria-label={`${item.author} on ${item.where}`}
        onFocus={onFocus}
      >
        <div class="grid items-center" style={{ gridTemplateColumns: '30px minmax(0,1fr) auto', columnGap: '10px' }}>
          {change
            ? <span class="upd-av" aria-hidden="true" style={{ background: 'var(--card-2)', color: 'var(--ink-2)', boxShadow: 'inset 0 0 0 1px var(--hair-2)' }}>{icon(item.kind === 'status' ? 'i-lucide-arrow-right-left' : 'i-lucide-pencil-line', 14)}</span>
            : <span class="upd-av" aria-hidden="true" style={{ background: avatarHue(item.author) }}>{initials(item.author)}</span>}
          <span class="min-w-0">
            <span class="block truncate" style={{ font: '600 14px/1.15 var(--serif)', letterSpacing: '-0.01em' }}>{updateTitle(item)}</span>
            <span class="flex items-center min-w-0" style={{ gap: '6px', marginTop: '3px', fontSize: '12px', color: 'var(--ink-3)' }}>
              <span class={`upd-mini ${SOURCE_CLASS[item.source]}`}><SourceMark source={item.source} /></span>
              <span class="truncate">{item.excerpt ? `Review on ${item.where}` : item.where}</span>
            </span>
          </span>
          <span class="flex items-center" style={{ gap: '8px', fontSize: '12px', color: 'var(--ink-3)' }}>
            {item.edited && <span class="upd-verdict" style={{ height: '18px', fontSize: '11px' }}>Edited</span>}
            {fresh && <span class="upd-new">New</span>}
            {item.at && <time dateTime={item.at} title={new Date(item.at).toLocaleString()}>{shortAgo(item.at)}</time>}
            {item.url && (
              <a href={item.url} target="_blank" rel="noopener noreferrer" class="grid place-items-center hover:text-ink" style={{ width: '24px', height: '24px', borderRadius: 'var(--r-xs)', color: 'var(--ink-3)' }} aria-label={`Open in ${SOURCE_NAMES[item.source]} (new tab)`}>
                {icon('i-lucide-external-link', 13)}
              </a>
            )}
          </span>
        </div>
        {item.context && !item.excerpt && <div class="truncate" style={{ fontSize: '12px', color: 'var(--ink-3)', fontStyle: 'italic' }} title={item.context}>On {item.context}</div>}
        {(fresh || open) && <Excerpt item={item} />}
        {item.kind === 'edit' ? <DiffBlock text={item.body} /> : <div
          class="upd-body cursor-pointer"
          style={fresh ? undefined : open ? quiet : { ...quiet, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}
          onClick={() => setOpen(!open)}
        >{item.body}</div>}
        {fresh && (
          <div class="flex items-center" style={{ gap: '8px' }}>
            <button type="button" disabled={busy} class="key-press inline-flex items-center" aria-keyshortcuts="S" onClick={onSend}
              style={{ gap: '7px', height: '32px', padding: '0 12px', borderRadius: 'var(--r-sm)', border: 0, cursor: 'pointer', font: '600 13px/1 var(--font)', background: 'var(--blue)', color: 'var(--on-state)', boxShadow: '0 2px 0 var(--blue-edge), 0 6px 16px -8px rgba(134,164,255,.55)' }}>
              {icon('i-lucide-terminal', 14)}Send to agent<span aria-hidden="true"><Key onInk>S</Key></span>
            </button>
            <button type="button" disabled={busy} class="inline-flex items-center" aria-keyshortcuts="E" onClick={onSeen}
              style={{ gap: '7px', height: '32px', padding: '0 12px', borderRadius: 'var(--r-sm)', border: 0, cursor: 'pointer', font: '500 13px/1 var(--font)', background: 'var(--card-2)', color: 'var(--ink)', boxShadow: 'var(--lit), 0 0 0 1px var(--hair-2)' }}>
              Seen<span aria-hidden="true"><Key>E</Key></span>
            </button>
            <span class="ml-auto" style={{ fontSize: '12px', color: 'var(--ink-3)' }}>Pastes, never presses Enter</span>
          </div>
        )}
      </article>
    </li>
  )
}

// the inbox: every watched source, then new comments to send or mark seen, then the earlier ones folded
export const UpdatesDrawer: FunctionComponent<{ updates: SessionUpdatesState; subtitle: string; onClose: () => void; onSent: () => void }> = ({ updates, subtitle, onClose, onSent }) => {
  const { view, checking, checkNow, markSeen, send } = updates
  const [busy, setBusy] = useState(false)
  const [focus, setFocus] = useState(0)
  const [showEarlier, setShowEarlier] = useState(false)
  const [status, setStatus] = useState('')
  const { fresh, earlier } = groupUpdates(view)
  const facts = sourceFacts(view)
  const checked = lastChecked(view)
  const index = Math.min(focus, Math.max(fresh.length - 1, 0))

  const act = (fn: () => Promise<void>, said: string, then?: () => void) => {
    if (busy) return
    setBusy(true)
    fn().then(() => { setStatus(said); then?.() }, err => showToast(errorText(err), 'error')).finally(() => setBusy(false))
  }
  // the drawer gives way to the terminal, where the comment now sits waiting for Enter
  const sendItem = (item: StoredUpdate) => act(() => send(item.id), 'Pasted into the terminal. Press Enter there to send it to the agent.', () => {
    showToast('Pasted into the terminal; press Enter to send it', 'success')
    onSent()
  })
  const seenItem = (item: StoredUpdate) => act(() => markSeen([item.id]), `Marked seen. ${Math.max(fresh.length - 1, 0)} left.`)
  const check = () => { void checkNow().catch(err => showToast(errorText(err), 'error')) }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || isTypingTarget(e.target) || !fresh.length) return
    const key = e.key.toLowerCase()
    if (key === 'j' || e.key === 'ArrowDown') { e.preventDefault(); setFocus(Math.min(index + 1, fresh.length - 1)) }
    else if (key === 'k' || e.key === 'ArrowUp') { e.preventDefault(); setFocus(Math.max(index - 1, 0)) }
    else if (key === 's') { e.preventDefault(); sendItem(fresh[index]) }
    else if (key === 'e') { e.preventDefault(); seenItem(fresh[index]) }
  }

  const header = (
    <div class="relative shrink-0 overflow-hidden" style={{ padding: '16px 18px 14px 22px' }}>
      <div class="aurora" aria-hidden="true" style={{ height: '200px' }} />
      <div class="relative flex items-center" style={{ gap: '14px' }}>
        <span class="led" style={{ '--lc': fresh.length ? 'var(--state-wait)' : 'var(--led-off)', minWidth: '44px', height: '44px', borderRadius: '12px', fontSize: '30px' }} aria-hidden="true">{fresh.length > 9 ? '9+' : fresh.length}</span>
        <div class="min-w-0 flex-1">
          <div class="flex items-center" style={{ gap: '10px' }}>
            <h2 style={{ font: '700 30px/1 var(--serif)', letterSpacing: '-0.035em' }}>Updates</h2>
            {fresh.length > 0 && <span class="sticker" style={{ '--c': 'var(--state-wait)' }}>{fresh.length} unseen</span>}
          </div>
          <div class="truncate" style={{ marginTop: '6px', fontSize: '12.5px', color: 'var(--ink-2)' }}>{subtitle}{checked ? `, checked ${shortAgo(checked)} ago` : ''}</div>
        </div>
        <button type="button" class="inline-flex items-center hover:text-ink" style={{ ...textButton, gap: '6px', fontSize: '13px' }} disabled={checking} onClick={check}>
          {icon(checking ? 'i-lucide-loader-circle animate-spin' : 'i-lucide-refresh-cw', 14)}Check now
        </button>
        <button type="button" class="grid place-items-center hover:text-ink" style={{ ...textButton, width: '32px', height: '32px', borderRadius: 'var(--r-sm)' }} aria-label="Close" onClick={onClose}>
          {icon('i-lucide-x', 16)}
        </button>
      </div>
      <ul class="relative flex flex-col" aria-label="Watched sources" style={{ gap: '6px', marginTop: '14px', padding: 0, listStyle: 'none' }}>
        {facts.map(f => <SourceRow key={f.source.key} facts={f} onCheck={check} />)}
      </ul>
    </div>
  )

  const footer = (
    <div class="flex flex-col" style={{ gap: '10px', padding: '10px 18px 14px', boxShadow: '0 -1px 0 var(--hair)' }}>
      <div class="upd-lock">
        <span style={{ color: 'var(--blue-ink)', display: 'inline-flex' }}>{icon('i-lucide-lock', 16)}</span>
        <span>Nothing reaches the agent until you send it.<small>Send to agent pastes into the terminal. You press Enter.</small></span>
      </div>
      <div class="flex flex-wrap items-center" style={{ gap: '6px 14px', fontSize: '12px', color: 'var(--ink-3)' }} aria-hidden="true">
        <span class="inline-flex items-center" style={{ gap: '5px' }}><Key>J</Key><Key>K</Key>move</span>
        <span class="inline-flex items-center" style={{ gap: '5px' }}><Key>S</Key>send</span>
        <span class="inline-flex items-center" style={{ gap: '5px' }}><Key>E</Key>seen</span>
        <span class="inline-flex items-center" style={{ gap: '5px' }}><Key>Esc</Key>close</span>
      </div>
    </div>
  )

  return (
    <Drawer title="Updates" onClose={onClose} header={header} footer={footer} width={488}>
      <div class="flex flex-col" style={{ gap: '12px' }} onKeyDown={onKeyDown}>
        <div class="sr-only" role="status" aria-atomic="true">{status}</div>
        {facts.filter(f => f.source.state !== 'ok').map(f => <div key={f.source.key} class="sr-only">{sourceProblem(f.source)}</div>)}
        {fresh.length > 0 ? (
          <div class="flex items-center justify-between" style={{ font: '600 13px/1 var(--serif)', color: 'var(--ink-2)' }}>
            <span>Unseen<span style={{ font: '400 12px/1 var(--font)', color: 'var(--ink-3)', marginLeft: '6px' }}>newest first</span></span>
            <button type="button" class="hover:text-ink" style={textButton} disabled={busy} onClick={() => act(() => markSeen('all'), 'Marked all seen.')}>Mark all seen</button>
          </div>
        ) : (
          <div class="flex items-center" style={{ gap: '8px', fontSize: '13px', color: 'var(--ink-2)' }}>
            <span style={{ color: 'var(--green)', display: 'inline-flex' }}>{icon('i-lucide-check', 15)}</span>All caught up
          </div>
        )}
        <ul class="flex flex-col" aria-label="New comments" style={{ gap: '12px', padding: 0, margin: 0, listStyle: 'none' }}>
          {fresh.map((item, i) => (
            <UpdateCard
              key={item.id}
              item={item}
              focused={i === index}
              busy={busy}
              onFocus={() => setFocus(i)}
              onSend={() => sendItem(item)}
              onSeen={() => seenItem(item)}
            />
          ))}
        </ul>
        {earlier.length > 0 && (
          <button type="button" class="inline-flex items-center self-start hover:text-ink" aria-expanded={showEarlier} style={{ ...textButton, gap: '5px' }} onClick={() => setShowEarlier(!showEarlier)}>
            {icon(showEarlier ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right', 13)}Earlier · {earlier.length} seen
          </button>
        )}
        {showEarlier && (
          <ul class="flex flex-col" style={{ gap: '8px', padding: 0, margin: 0, listStyle: 'none' }}>
            {earlier.map(item => <UpdateCard key={item.id} item={item} focused={false} busy={busy} />)}
          </ul>
        )}
      </div>
    </Drawer>
  )
}

// ⇧U opens the drawer of the session whose tab is showing
export function useUpdatesShortcut(active: boolean, open: () => void): void {
  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent) => {
      if (e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'u' && !isTypingTarget(e.target)) { e.preventDefault(); open() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active, open])
}
