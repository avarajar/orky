import type { FunctionComponent } from 'preact'
import { useEffect, useMemo, useRef } from 'preact/hooks'
import { useSignal } from '@preact/signals'
import type { CWSession, SessionStateEntry } from '@forge-dev/core'
import { getHarnessStyle, projectOf, sessionKey, sessionLabel, soft, stateToken, ticketId } from '../config/types.js'
import { commentSessions, laneSessions, rowVerb } from '../config/lane.js'
import { sessionStates } from '../hooks/useSessionStates.js'
import { modalOpen, useShortcut } from '../hooks/useShortcut.js'
import { StateAge } from './StateAge.js'
import { Key } from './Key.js'
import { StateSticker } from './StateSticker.js'
import { TicketStatus, UpdatesPill } from './SessionUpdates.js'
import { updateCounts, updatesDrawerFor } from '../hooks/useSessionUpdates.js'

/* ── Cards ── */

const BODY: Partial<Record<SessionStateEntry['state'], string>> = {
  permission: 'Wants approval',
  waiting: 'Waiting for your reply',
  error: 'Open it to see what failed',
}

// the key that answers a card, when it has one
const KEYCAP: Partial<Record<SessionStateEntry['state'], string>> = { permission: '↵', waiting: 'R' }

const LaneButton: FunctionComponent<{ label: string; keycap?: string; solid?: boolean; onClick: () => void }> = ({ label, keycap, solid, onClick }) => (
  <button
    type="button"
    class="inline-flex items-center cursor-pointer whitespace-nowrap transition-colors duration-150"
    style={{
      gap: '8px', height: '28px', padding: '0 8px', borderRadius: '8px', fontSize: '12px', fontWeight: 500,
      border: `1px solid ${solid ? 'var(--ink)' : 'var(--hair-2)'}`,
      background: solid ? 'var(--ink)' : 'var(--card)',
      color: solid ? 'var(--bg)' : 'var(--ink)',
    }}
    onClick={(e: Event) => { e.stopPropagation(); onClick() }}
  >
    {label}
    {keycap && <Key onInk={solid}>{keycap}</Key>}
  </button>
)

const AskCard: FunctionComponent<{ session: CWSession; entry: SessionStateEntry; position: number; selected: boolean; onSelect: () => void; onOpen: () => void }> = ({
  session, entry, position, selected, onSelect, onOpen,
}) => {
  const token = stateToken(entry)
  const tone = `var(${token})`
  const where = [projectOf(session) || 'No project', getHarnessStyle(session.harness).label, ticketId(session)].filter(Boolean).join(' · ')
  return (
    <div
      data-lane-key={sessionKey(session)}
      aria-current={selected ? 'true' : undefined}
      class="lift sticker-host relative grid cursor-pointer"
      style={{
        gridTemplateColumns: '30px minmax(0,1fr)', gap: '12px', padding: '14px 16px 16px 14px', borderRadius: 'var(--r-md)',
        background: soft('--card', 96),
        boxShadow: selected
          ? `var(--lit), 0 0 0 1px ${soft(token, 50)}, 0 24px 44px -26px color-mix(in srgb, ${tone} var(--underlight), transparent)`
          : 'var(--lit), 0 0 0 1px var(--hair)',
      }}
      onClick={() => { onSelect(); onOpen() }}
    >
      <span aria-hidden="true" style={{ position: 'absolute', left: 0, top: '14px', bottom: '14px', width: selected ? '4px' : '3px', borderRadius: '0 3px 3px 0', background: tone }} />
      <span
        class="led slot"
        aria-label={`Queue position ${position}`}
        style={{ '--lc': selected ? tone : 'var(--led-off)' }}
      >{position}</span>
      <div class="flex flex-col min-w-0" style={{ gap: '9px' }}>
        <div class="flex items-center" style={{ gap: '8px', paddingTop: '2px' }}>
          <StateSticker entry={entry} />
          <UpdatesPill sessionKey={sessionKey(session)} />
          <span class="mono" style={{ marginLeft: 'auto', fontSize: '11.5px', color: 'var(--ink-3)' }}><StateAge entry={entry} /></span>
        </div>
        <h3 style={{ font: '600 17.5px/1.25 var(--serif)', letterSpacing: '-0.01em', overflowWrap: 'anywhere' }}>{sessionLabel(session)}</h3>
        <div class="flex items-center min-w-0" style={{ gap: '8px', fontSize: '12px', color: 'var(--ink-2)' }}><span class="truncate">{where}</span><TicketStatus sessionKey={sessionKey(session)} /></div>
        <p style={{ fontSize: '13px', lineHeight: 1.5, color: 'var(--ink-2)' }}>{BODY[entry.state] ?? 'Open it to see what happened'}</p>
        <div class="flex flex-wrap" style={{ gap: '8px', opacity: selected ? 1 : 0.75, transition: 'opacity .2s var(--ease)' }}>
          <LaneButton label={rowVerb(entry).label} keycap={KEYCAP[entry.state]} solid={entry.state === 'permission'} onClick={onOpen} />
        </div>
      </div>
    </div>
  )
}

// a session with unread comments: who it is and how many, and Read opens its Updates drawer
const CommentCard: FunctionComponent<{ session: CWSession; count: number; onOpen: () => void }> = ({ session, count, onOpen }) => {
  const where = [projectOf(session) || 'No project', ticketId(session)].filter(Boolean).join(' · ')
  return (
    <div
      class="lift relative grid cursor-pointer"
      style={{ gridTemplateColumns: '30px minmax(0,1fr) auto', alignItems: 'center', gap: '12px', padding: '12px 14px', borderRadius: 'var(--r-md)', background: soft('--card', 96), boxShadow: 'var(--lit), 0 0 0 1px var(--hair)' }}
      onClick={onOpen}
    >
      <span class="led slot" style={{ '--lc': 'var(--state-wait)', height: '30px', fontSize: '20px' }} aria-hidden="true">{count > 9 ? '9+' : count}</span>
      <span class="min-w-0">
        <span class="block truncate" style={{ font: '600 15px/1.25 var(--serif)', letterSpacing: '-0.01em' }}>{sessionLabel(session)}</span>
        <span class="flex items-center min-w-0" style={{ gap: '8px', marginTop: '3px', fontSize: '12px', color: 'var(--ink-2)' }}><span class="truncate">{count} new update{count === 1 ? '' : 's'} · {where}</span><TicketStatus sessionKey={sessionKey(session)} /></span>
      </span>
      <LaneButton label="Read" onClick={onOpen} />
    </div>
  )
}

/* ── Lane ── */

// Enter on a focused control belongs to that control
const ownsEnter = (el: EventTarget | null): boolean =>
  Boolean((el as Partial<Element> | null)?.closest?.('button, a, select, [role="button"], [role="tab"], [role="option"], [role="menuitem"]'))

export const Lane: FunctionComponent<{ spaces: CWSession[]; project: string | null; onOpen: (s: CWSession) => void }> = ({ spaces, project, onOpen }) => {
  const states = sessionStates.value
  const asks = useMemo(() => laneSessions(spaces, states, project), [spaces, states, project])
  const counts = updateCounts.value
  const commented = useMemo(() => commentSessions(spaces, states, counts, project), [spaces, states, counts, project])
  const readComments = (s: CWSession) => { updatesDrawerFor.value = sessionKey(s); onOpen(s) }
  const chosen = useSignal<string | null>(null)
  const selectedKey = asks.some(s => sessionKey(s) === chosen.value) ? chosen.value : asks[0] ? sessionKey(asks[0]) : null
  const listRef = useRef<HTMLDivElement>(null)

  useShortcut((e) => {
    const k = e.key.toLowerCase()
    const move = k === 'j' || k === 'k'
    const wantsOpen = (e.key === 'Enter' && !ownsEnter(e.target)) || k === 'r'
    if ((!move && !wantsOpen) || asks.length === 0 || modalOpen()) return
    const at = Math.max(0, asks.findIndex(s => sessionKey(s) === selectedKey))
    if (move) {
      e.preventDefault()
      chosen.value = sessionKey(asks[Math.min(asks.length - 1, Math.max(0, at + (k === 'j' ? 1 : -1)))])
    } else if (k !== 'r' || states[sessionKey(asks[at])]?.state === 'waiting') {
      e.preventDefault()
      onOpen(asks[at])
    }
  })

  useEffect(() => {
    if (!selectedKey) return
    const card = listRef.current?.querySelector(`[data-lane-key="${CSS.escape(selectedKey)}"]`)
    card?.scrollIntoView({ block: 'nearest' })
  }, [selectedKey])

  return (
    <aside class="task-lane relative flex flex-col min-h-0" style={{ background: soft('--bg-2', 82), boxShadow: 'inset -1px 0 0 var(--hair)', overflowY: 'auto' }} aria-label="Sessions that need you">
      <div class="aurora" aria-hidden="true" />
      <div class="relative flex items-baseline justify-between" style={{ gap: '12px', padding: '22px 20px 14px' }}>
        <h2 style={{ font: '600 30px/1.05 var(--serif)', letterSpacing: '-0.025em' }}>
          {asks.length > 0
            ? <><span class="led lg" style={{ marginRight: '8px', verticalAlign: '4px', '--lc': 'var(--state-perm)' }}>{asks.length}</span>need you</>
            : 'All clear'}
        </h2>
        <span class="truncate" style={{ fontSize: '12px', color: 'var(--ink-3)' }}>{project ?? 'oldest first'}</span>
      </div>
      <div ref={listRef} class="relative flex flex-col" style={{ gap: '10px', padding: '0 12px' }}>
        {asks.map((s, i) => (
          <AskCard
            key={sessionKey(s)}
            session={s}
            entry={states[sessionKey(s)]!}
            position={i + 1}
            selected={sessionKey(s) === selectedKey}
            onSelect={() => { chosen.value = sessionKey(s) }}
            onOpen={() => onOpen(s)}
          />
        ))}
        {asks.length === 0 && commented.length === 0 && (
          <div style={{ margin: '8px 0', padding: '24px 20px', borderRadius: '12px', border: '1px dashed var(--hair-2)', color: 'var(--ink-3)', fontSize: '13px', lineHeight: 1.5 }}>
            <b style={{ display: 'block', font: '400 18px var(--serif)', color: 'var(--ink)', marginBottom: '4px' }}>Nothing needs you</b>
            Agents keep working. An approval, a question or an error lands here, oldest first.
          </div>
        )}
        {commented.length > 0 && (
          <>
            <h3 class="flex items-baseline" style={{ gap: '8px', margin: asks.length ? '14px 4px 0' : '4px 4px 0', font: '600 15px/1.2 var(--serif)', color: 'var(--ink-2)' }}>
              New on tickets<span style={{ font: '400 12px/1 var(--font)', color: 'var(--ink-3)' }}>comments and edits</span>
            </h3>
            {commented.map(s => <CommentCard key={sessionKey(s)} session={s} count={counts[sessionKey(s)] ?? 0} onOpen={() => readComments(s)} />)}
          </>
        )}
      </div>
      <div class="relative flex flex-wrap" style={{ marginTop: 'auto', gap: '8px 16px', padding: '16px 20px', boxShadow: 'inset 0 1px 0 var(--hair)', fontSize: '12px', color: 'var(--ink-3)' }}>
        <span class="inline-flex items-center" style={{ gap: '4px' }}><Key>J</Key><Key>K</Key> move</span>
        <span class="inline-flex items-center" style={{ gap: '4px' }}><Key>↵</Key> open</span>
        <span class="inline-flex items-center" style={{ gap: '4px' }}><Key>R</Key> reply</span>
      </div>
    </aside>
  )
}
