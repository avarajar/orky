import { type FunctionComponent } from 'preact'
import { useState } from 'preact/hooks'
import { showToast } from '@forge-dev/ui'
import type { SourceStatus, StoredUpdate } from '@forge-dev/core'
import { errorText } from '../config/api.js'
import { shortAgo, soft } from '../config/types.js'
import { SOURCE_ICONS, SOURCE_NAMES, groupUpdates, lastChecked, sourceProblem } from '../config/updates.js'
import { Side } from './Side.js'
import { updateCounts, useSessionUpdates } from '../hooks/useSessionUpdates.js'

// the unread count of one session, for rows, lane cards and tabs
export const UpdatesPill: FunctionComponent<{ sessionKey: string }> = ({ sessionKey }) => {
  const n = updateCounts.value[sessionKey] ?? 0
  if (n === 0) return null
  return (
    <span
      class="mono inline-flex items-center shrink-0"
      style={{ gap: '4px', height: '18px', padding: '0 7px', borderRadius: 'var(--r-pill)', fontSize: '11px', fontWeight: 600, color: 'var(--state-wait)', background: soft('--state-wait', 18) }}
      title={`${n} new comment${n === 1 ? '' : 's'} on the ticket, page or pull requests`}
      aria-label={`${n} new comment${n === 1 ? '' : 's'}`}
    >
      <span class="i-lucide-message-square" style={{ width: '11px', height: '11px' }} />{n}
    </span>
  )
}

const textButton = { border: 0, background: 'none', color: 'inherit', cursor: 'pointer', padding: 0, fontSize: '12px' }

const smallButton = { padding: '4px 10px', borderRadius: 'var(--r-sm)', border: 0, fontSize: '12px', fontWeight: 500, cursor: 'pointer' }

const UpdateItem: FunctionComponent<{ item: StoredUpdate; onSend?: () => void; onSeen?: () => void; busy?: boolean }> = ({ item, onSend, onSeen, busy }) => {
  const [open, setOpen] = useState(false)
  const fresh = item.state === 'new'
  return (
    <div class="flex flex-col min-w-0" style={{ gap: '5px', padding: '10px 12px', borderRadius: 'var(--r-sm)', background: fresh ? soft('--state-wait', 10) : 'var(--well)', boxShadow: fresh ? `inset 3px 0 0 var(--state-wait), inset 0 0 0 1px ${soft('--state-wait', 30)}` : 'inset 0 0 0 1px var(--ring)' }}>
      <div class="flex items-center min-w-0" style={{ gap: '6px', fontSize: '11.5px', color: 'var(--ink-3)' }}>
        <span class={SOURCE_ICONS[item.source]} style={{ flex: 'none', width: '12px', height: '12px' }} title={SOURCE_NAMES[item.source]} />
        <span class="truncate" style={{ color: 'var(--ink)', fontWeight: 600 }}>{item.author}</span>
        <span class="shrink-0">· {item.where}</span>
        <span class="flex-1" />
        {item.at && <span class="mono shrink-0" title={new Date(item.at).toLocaleString()}>{shortAgo(item.at)}</span>}
        {item.url && (
          <a href={item.url} target="_blank" rel="noopener noreferrer" class="shrink-0 hover:text-ink" style={{ color: 'var(--ink-3)' }} title={`Open in ${SOURCE_NAMES[item.source]}`}>
            <span class="i-lucide-external-link" style={{ display: 'inline-block', width: '12px', height: '12px' }} />
          </a>
        )}
      </div>
      {item.context && <div class="truncate" style={{ fontSize: '11.5px', color: 'var(--ink-3)', fontStyle: 'italic' }} title={item.context}>On {item.context}</div>}
      <div
        class="cursor-pointer"
        style={{ fontSize: '12.5px', lineHeight: 1.45, color: 'var(--ink-2)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', ...(open ? {} : { display: '-webkit-box', WebkitLineClamp: 6, WebkitBoxOrient: 'vertical', overflow: 'hidden' }) }}
        onClick={() => setOpen(!open)}
        title={open ? 'Fold' : 'Show all'}
      >{item.body}</div>
      {fresh && (
        <div class="flex" style={{ gap: '6px', marginTop: '2px' }}>
          <button type="button" disabled={busy} style={{ ...smallButton, background: 'var(--ink)', color: 'var(--bg)' }} onClick={onSend} title="Paste it into the terminal; you press Enter">Send to agent</button>
          <button type="button" disabled={busy} style={{ ...smallButton, background: 'var(--card)', color: 'var(--ink)', boxShadow: 'var(--shadow-s)' }} onClick={onSeen}>Seen</button>
        </div>
      )}
    </div>
  )
}

// what people wrote on the session's ticket, page and pull requests; nothing reaches the agent without Send
export const SessionUpdatesPanel: FunctionComponent<{ project: string; sessionDir: string; active: boolean }> = ({ project, sessionDir, active }) => {
  const { view, checking, checkNow, markSeen, send } = useSessionUpdates(project, sessionDir, active)
  const [busy, setBusy] = useState<string | null>(null)
  const [showEarlier, setShowEarlier] = useState(false)
  if (!view || view.sources.length === 0) return null

  const { fresh, earlier } = groupUpdates(view)
  const problems = view.sources.map(sourceProblem).filter((p): p is string => !!p)
  const checked = lastChecked(view)
  const act = (id: string, fn: () => Promise<void>, done?: string) => {
    setBusy(id)
    fn().then(() => { if (done) showToast(done, 'success') }, err => showToast(errorText(err), 'error')).finally(() => setBusy(null))
  }

  const aside = (
    <span class="flex items-center" style={{ gap: '10px', color: 'var(--ink-3)' }}>
      {fresh.length > 1 && <button type="button" class="hover:text-ink" style={textButton} onClick={() => act('all', () => markSeen('all'))}>All seen</button>}
      <button type="button" class="hover:text-ink inline-flex items-center" style={{ ...textButton, gap: '5px' }} disabled={checking} onClick={() => { void checkNow().catch(err => showToast(errorText(err), 'error')) }} title="Check now">
        <span class={checking ? 'i-lucide-loader-circle animate-spin' : 'i-lucide-refresh-cw'} style={{ display: 'inline-block', width: '13px', height: '13px' }} />
        {checked && <span class="mono" style={{ fontSize: '11px' }}>{shortAgo(checked)}</span>}
      </button>
    </span>
  )

  return (
    <Side title={fresh.length ? `Updates · ${fresh.length} new` : 'Updates'} aside={aside}>
    <div class="flex flex-col" style={{ gap: '8px' }}>
      <div class="flex flex-wrap items-center" style={{ gap: '6px' }}>
        {view.sources.map(s => <SourceChip key={s.key} source={s} count={fresh.filter(i => i.where === s.where && i.source === s.source).length} />)}
      </div>
      {fresh.length === 0 && (
        <div class="flex items-center" style={{ gap: '7px', fontSize: '12.5px', color: 'var(--ink-2)', padding: '2px 0' }}>
          <span class="i-lucide-check" style={{ display: 'inline-block', width: '14px', height: '14px', color: 'var(--state-work)' }} />
          No new comments
        </div>
      )}
      {fresh.map(item => (
        <UpdateItem
          key={item.id}
          item={item}
          busy={busy !== null}
          onSend={() => act(item.id, () => send(item.id), 'Pasted into the terminal; press Enter to send it')}
          onSeen={() => act(item.id, () => markSeen([item.id]))}
        />
      ))}
      {problems.map(p => <div key={p} style={{ fontSize: '11.5px', color: 'var(--state-err)' }}>{p}</div>)}
      {earlier.length > 0 && (
        <button type="button" class="inline-flex items-center hover:text-ink self-start" style={{ ...textButton, gap: '4px', color: 'var(--ink-2)' }} onClick={() => setShowEarlier(!showEarlier)}>
          <span class={showEarlier ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'} style={{ display: 'inline-block', width: '13px', height: '13px' }} />
          {showEarlier ? 'Hide earlier' : `Earlier comments · ${earlier.length}`}
        </button>
      )}
      {showEarlier && earlier.map(item => <UpdateItem key={item.id} item={item} />)}
    </div>
    </Side>
  )
}

// one watched source: its icon and name, amber with its new count, red when it cannot be read
const SourceChip: FunctionComponent<{ source: SourceStatus; count: number }> = ({ source, count }) => {
  const tone = source.state !== 'ok' ? '--state-err' : count > 0 ? '--state-wait' : null
  return (
    <a
      href={source.url}
      target="_blank"
      rel="noopener noreferrer"
      class="inline-flex items-center"
      style={{ gap: '5px', height: '24px', padding: '0 9px', borderRadius: 'var(--r-pill)', fontSize: '12px', fontWeight: 500, textDecoration: 'none', color: tone ? `var(${tone})` : 'var(--ink-2)', background: tone ? soft(tone, 16) : 'var(--well)', boxShadow: tone ? 'none' : 'inset 0 0 0 1px var(--ring)' }}
      title={source.state !== 'ok' ? sourceProblem(source) ?? '' : `Watching ${SOURCE_NAMES[source.source]} ${source.where}${source.checkedAt ? `, checked ${shortAgo(source.checkedAt)} ago` : ''}`}
    >
      <span class={SOURCE_ICONS[source.source]} style={{ display: 'inline-block', width: '12px', height: '12px' }} />
      {source.where}
      {count > 0 && <span class="mono" style={{ fontWeight: 700 }}>{count}</span>}
      {source.state !== 'ok' && <span class="i-lucide-triangle-alert" style={{ display: 'inline-block', width: '12px', height: '12px' }} />}
    </a>
  )
}
