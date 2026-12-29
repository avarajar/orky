import { type FunctionComponent, type JSX } from 'preact'
import { useState } from 'preact/hooks'
import type { CWSession, SessionStateEntry, TaskReviewState } from '@forge-dev/core'
import { StateGlyph } from '@forge-dev/ui'
import {
  getHarnessStyle, getTypeStyle, inkOf, needsYou, projectOf, sessionKey, sessionLabel, shortAgo, soft,
  stateShape, stateToken, ticketId, ticketLink,
} from '../config/types.js'
import { rowVerb } from '../config/lane.js'
import { reviewNote, rowStatus } from '../config/review.js'
import { sessionStates } from '../hooks/useSessionStates.js'
import { autoApproves } from '../hooks/useAutoApprove.js'
import { useTaskReview } from '../hooks/useTaskReview.js'
import { StateAge } from './StateAge.js'
import { MemoryPill } from './MemoryPill.js'
import { TicketStatus, UpdatesPill } from './SessionUpdates.js'

/* ── Small pieces ── */

export const TypeTile: FunctionComponent<{ type: string; size?: number; radius?: number; font?: number }> = ({ type, size = 28, radius = 9, font = 11 }) => {
  const s = getTypeStyle(type)
  return (
    <span
      class="grid place-items-center shrink-0"
      title={s.label}
      style={{ width: `${size}px`, height: `${size}px`, borderRadius: `${radius}px`, background: s.solid, color: s.on, fontSize: `${font + 1}px`, boxShadow: 'inset 0 1px 0 rgba(255,255,255,.18)' }}
    >
      <span class={s.icon} aria-hidden="true" />
    </span>
  )
}

// the row's full-height type block, icon over word; quiet for idle and exited rows
const TypeBlock: FunctionComponent<{ type: string; quiet: boolean }> = ({ type, quiet }) => {
  const s = getTypeStyle(type)
  return (
    <span class={`tblk${quiet ? ' quiet' : ''}`} style={s.vars} title={s.label}>
      <span class={`${s.icon} hop`} aria-hidden="true" />
      <span class="tblk-word">{s.label}</span>
    </span>
  )
}

// the ticket as a short mono link; the row stays the button around it
const TicketTag: FunctionComponent<{ session: CWSession }> = ({ session }) => {
  const ticket = ticketLink(session)
  const id = ticketId(session)
  if (!ticket || !id || id.toLowerCase() === sessionLabel(session).toLowerCase()) return null
  return (
    <a
      class="mono shrink-0 hover:text-ink"
      style={{ fontSize: '11.5px', color: 'var(--ink-3)', textDecoration: 'none' }}
      href={ticket.url}
      target="_blank"
      rel="noopener noreferrer"
      title={ticket.url}
      onClick={(e: Event) => e.stopPropagation()}
      onKeyDown={(e: KeyboardEvent) => e.stopPropagation()}
    >
      {id}
    </a>
  )
}

// a review the person approved, by hand or automatically, or whose check found something missing
const ApprovalPill: FunctionComponent<{ review: TaskReviewState | null; sessionKey: string }> = ({ review, sessionKey }) => {
  const note = review?.pr.status === 'found' ? reviewNote(review.pr, autoApproves.value[sessionKey]) : null
  if (!note) return null
  return (
    <span class="shrink-0 inline-flex items-center" style={{ gap: '4px', height: '18px', padding: '0 7px', borderRadius: 'var(--r-pill)', fontSize: '11px', fontWeight: 600, color: inkOf(note.token), background: soft(note.token, 18) }}>
      <span class={note.token === '--green' ? 'i-lucide-check' : 'i-lucide-git-commit-horizontal'} aria-hidden="true" style={{ width: '11px', height: '11px' }} />{note.label}
    </span>
  )
}

const plainStatus = (s: CWSession): string =>
  s.type === 'loop' ? (s.loop_interval ? `every ${s.loop_interval}` : 'self-paced')
  : `${s.opens} session${s.opens === 1 ? '' : 's'}`

// the state label and how long it has held; a session without a terminal is idle
const StateCell: FunctionComponent<{ entry: SessionStateEntry | undefined; tone: string | null }> = ({ entry, tone }) => (
  <span class="task-state truncate" style={{ fontSize: '12px', color: tone ? `var(${tone})` : 'var(--ink-3)' }}>
    {entry ? <StateAge entry={entry} withLabel /> : 'Idle'}
  </span>
)

/* ── Active task row ── */

interface TaskRowProps {
  session: CWSession
  onSelect: () => void
  onMarkDone?: () => void | Promise<void>
  showProject?: boolean
  // the list's common harness; a row on another one names it
  defaultHarness?: string
}

const RowView: FunctionComponent<TaskRowProps & { review: TaskReviewState | null; status: string }> = ({
  session, onSelect, onMarkDone, showProject, defaultHarness, review, status,
}) => {
  const [closing, setClosing] = useState(false)
  const key = sessionKey(session)
  const entry = sessionStates.value[key]
  const need = needsYou(entry)
  const token = entry ? stateToken(entry) : '--state-idle'
  const verb = rowVerb(entry, review)
  const closes = verb.label === 'Close' && Boolean(onMarkDone)
  const harness = session.harness ?? 'claude'
  const projectNote = showProject ? projectOf(session) || 'no project' : ''
  const otherHarness = defaultHarness !== undefined && harness !== defaultHarness ? getHarnessStyle(harness) : null
  // live work keeps the bright block; idle and clean exits go quiet
  const quiet = !need && (!entry || entry.state === 'idle' || entry.state === 'exited')
  // closing waits for cw --done, so the button stays busy and cannot send a second close
  const markDone = async () => {
    if (!onMarkDone || closing) return
    setClosing(true)
    try {
      await onMarkDone()
    } finally {
      setClosing(false)
    }
  }
  const stateTone = need || entry?.state === 'working' ? token : null
  return (
    <div
      class={`task-row lift hop-host group cursor-pointer${need ? ' need' : ''}${quiet ? ' quiet' : ''}${closes ? ' has-close' : ''}`}
      style={{ '--c': `var(${token})` } as JSX.CSSProperties}
      onClick={onSelect}
      role="button"
      tabIndex={0}
      aria-label={`${verb.label} ${sessionLabel(session)}`}
      onKeyDown={(e: KeyboardEvent) => {
        if (e.target !== e.currentTarget) return
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect() }
      }}
    >
      <TypeBlock type={session.type} quiet={quiet} />
      <span class="grid place-items-center">
        <StateGlyph
          shape={entry ? stateShape(entry) : 'hollow'}
          color={`var(${token})`}
          live={entry?.state === 'working'}
          size={9}
        />
      </span>
      <div class="flex flex-col justify-center min-w-0" style={{ gap: '3px' }}>
        <div class="task-title flex items-center min-w-0" style={{ gap: '8px' }}>
          <span class="truncate">{sessionLabel(session)}</span>
          {otherHarness && (
            <span class="shrink-0 inline-flex items-center" style={{ height: '18px', padding: '0 7px', borderRadius: 'var(--r-pill)', fontSize: '11px', fontWeight: 500, color: otherHarness.ink, background: otherHarness.bg }}>
              {otherHarness.label}
            </span>
          )}
        </div>
        <div class="flex items-center min-w-0" style={{ gap: '8px', fontSize: '11.5px', color: 'var(--ink-3)' }}>
          {projectNote && <span class="task-project truncate shrink-0" style={{ maxWidth: '40%', fontSize: '12px', color: 'var(--ink-2)' }}>{projectNote}</span>}
          <MemoryPill project={projectOf(session)} />
          <UpdatesPill sessionKey={key} />
          <ApprovalPill review={review} sessionKey={key} />
          <TicketTag session={session} />
          <TicketStatus sessionKey={key} />
          <span class="task-git mono truncate" title={status}>{status}</span>
        </div>
      </div>
      <StateCell entry={entry} tone={stateTone} />
      <span class="mono num text-right whitespace-nowrap" style={{ fontSize: '11.5px', color: 'var(--ink-3)' }} title={new Date(session.last_opened).toLocaleString()}>
        {shortAgo(session.last_opened)}
      </span>
      <span class="task-done-cell grid place-items-center">
        {onMarkDone && (
          <button
            type="button"
            class={`task-done grid place-items-center cursor-pointer transition-colors duration-150 hover:text-ink disabled:cursor-wait${closing ? ' busy' : ''}${closes ? ' is-close' : ''}`}
            style={{ width: '26px', height: '26px', borderRadius: '8px', border: '1px solid var(--hair-2)', background: 'var(--card)', color: 'var(--ink-2)' }}
            onClick={(e: Event) => { e.stopPropagation(); void markDone() }}
            disabled={closing}
            title={closing ? 'Closing…' : verb.label === 'Close' ? 'Close' : 'Mark done'}
            aria-label={verb.label === 'Close' ? 'Close' : 'Mark done'}
          >
            <span class={closing ? 'i-lucide-loader-2 animate-spin' : 'i-lucide-check'} style={{ width: '13px', height: '13px' }} />
          </button>
        )}
      </span>
      {/* decorative: the row itself is the button */}
      <span class="justify-self-end inline-flex items-center whitespace-nowrap" aria-hidden="true" style={{ fontSize: '12px', fontWeight: 500, color: need ? `var(${token})` : 'var(--ink-2)' }}>
        {verb.label}
      </span>
    </div>
  )
}

// only task and review rows read review state
const ReviewedRow: FunctionComponent<TaskRowProps> = (props) => {
  const entry = useTaskReview(props.session)
  const status = !entry ? 'checking…' : entry.error !== null ? 'changes unknown' : rowStatus(entry.state)
  return <RowView {...props} review={entry?.state ?? null} status={status} />
}

export const TaskRow: FunctionComponent<TaskRowProps> = (props) =>
  props.session.type === 'task' || props.session.type === 'review'
    ? <ReviewedRow {...props} />
    : <RowView {...props} review={null} status={plainStatus(props.session)} />

/* ── Done row — struck through, muted ── */

export const DoneRow: FunctionComponent<{ session: CWSession; onSelect: () => void }> = ({ session, onSelect }) => (
  <div
    class="done-row cursor-pointer transition-colors duration-150 hover:bg-card"
    onClick={onSelect}
    role="button"
    tabIndex={0}
    onKeyDown={(e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect() } }}
  >
    <span class="grid place-items-center"><StateGlyph shape="hollow" color="var(--state-idle)" size={9} /></span>
    <span class="truncate" style={{ textDecoration: 'line-through', textDecorationColor: 'var(--ink-4)' }}>{sessionLabel(session)}</span>
    <span class="done-project truncate">{[projectOf(session), ticketId(session)].filter(Boolean).join(' · ')}</span>
    <span class="mono num text-right">{shortAgo(session.closed ?? session.last_opened)}</span>
  </div>
)
