import type { ComponentChildren, FunctionComponent } from 'preact'
import type { StoredUpdate } from '@forge-dev/core'
import { useEffect, useState } from 'preact/hooks'
import { signal } from '@preact/signals'
import { shortAgo } from '../config/types.js'
import { SOURCE_NAMES, VERDICT_WORDS, groupUpdates, sourceProblem } from '../config/updates.js'
import { loadSessionUpdates, markUpdatesSeen, phoneUpdates, sendUpdate } from './store.js'

export const updatesSheetOpen = signal(false)

const title = (item: StoredUpdate): string =>
  item.kind === 'status' ? 'Status changed' : item.kind === 'edit' ? `${item.author} edited` : item.author

// one comment, edit or status change: who or what, where, when, and its words (a changed description as its diff)
const PhoneUpdate: FunctionComponent<{ item: StoredUpdate; quiet?: boolean; children?: ComponentChildren }> = ({ item, quiet, children }) => (
  <div class="ph-permcard" style={{ '--state-perm': quiet ? 'var(--hair-2)' : 'var(--state-wait)', opacity: quiet ? 0.85 : 1 }}>
    <div class="ph-permcard-h">{title(item)} · {item.where}{item.at ? ` · ${shortAgo(item.at)}` : ''}{item.edited ? ' · edited' : ''}</div>
    {item.excerpt && <pre>{`${item.excerpt.path}:${item.excerpt.line}\n${item.excerpt.lines.map(l => `${l.n}  ${l.text}`).join('\n')}`}</pre>}
    {item.context && !item.excerpt && <div class="ph-hint" style={{ margin: 0 }}>On {item.context}</div>}
    {item.kind === 'edit'
      ? <pre style={{ whiteSpace: 'pre-wrap' }}>{item.body}</pre>
      : <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: quiet ? '13px' : '14px', lineHeight: 1.5 }}>{item.body}</div>}
    {children}
  </div>
)

// New comments on a session's ticket, page and pull requests, to read on the phone and mark seen or send to the
// agent; nothing reaches it without Send, and Send only pastes
export const UpdatesSheet: FunctionComponent<{ project: string; sessionDir: string; live: boolean }> = ({ project, sessionDir, live }) => {
  const open = updatesSheetOpen.value
  const key = `${project}::${sessionDir}`
  const [busy, setBusy] = useState(false)
  const [showEarlier, setShowEarlier] = useState(false)
  useEffect(() => { if (open) void loadSessionUpdates(project, sessionDir) }, [open, key])
  const close = () => { updatesSheetOpen.value = false }
  const view = phoneUpdates.value[key] ?? null
  const { fresh, earlier } = groupUpdates(view)
  const act = async (fn: () => Promise<boolean>) => {
    setBusy(true)
    try { await fn() } finally { setBusy(false) }
  }

  return <>
    <div class={open ? 'ph-scrim on' : 'ph-scrim'} onClick={close} />
    <div class={open ? 'ph-sheet on' : 'ph-sheet'} role="dialog" aria-modal="true" aria-label="Updates">
      <div class="ph-grab" />
      <h3 class="ph-sheet-h">{fresh.length ? `${fresh.length} new` : 'Updates'}</h3>
      <div class="ph-hint">Nothing reaches the agent until you send it. Send pastes it into the terminal on the Mac{live ? '' : ', once the session is resumed'}.</div>
      {(view?.sources ?? []).map(s => (
        <div key={s.key} class="ph-hint" style={{ margin: '0 0 4px' }}>
          {SOURCE_NAMES[s.source]} {s.where}{s.title ? ` · ${s.title}` : ''}{s.verdict ? ` · ${VERDICT_WORDS[s.verdict]}` : ''}
          {s.state !== 'ok' && <span style={{ color: 'var(--state-err)' }}> · {sourceProblem(s)}</span>}
        </div>
      ))}
      {!view ? <div class="ph-empty">Reading…</div> : fresh.length === 0 ? <div class="ph-done">Nothing new ✓</div> : (
        <div class="flex flex-col" style={{ gap: '10px', marginTop: '8px' }}>
          {fresh.map(item => <PhoneUpdate key={item.id} item={item}>
            <div class="ph-acts">
              <button class="ph-btn primary" disabled={busy || !live} onClick={() => act(async () => { const sent = await sendUpdate(project, sessionDir, item.id); if (sent) close(); return sent })}>Send to agent</button>
              <button class="ph-btn" disabled={busy} onClick={() => act(() => markUpdatesSeen(project, sessionDir, [item.id]))}>Seen</button>
              {item.url && <a class="ph-link" href={item.url} target="_blank" rel="noopener">Open ↗</a>}
            </div>
          </PhoneUpdate>)}
          {fresh.length > 1 && <button class="ph-btn ghost" disabled={busy} onClick={() => act(() => markUpdatesSeen(project, sessionDir, 'all'))}>Mark all seen</button>}
        </div>
      )}
      {earlier.length > 0 && <>
        <button class="ph-sec ph-sec-btn" aria-expanded={showEarlier} onClick={() => setShowEarlier(!showEarlier)}>
          <span>Earlier</span><span>{earlier.length} {showEarlier ? '▴' : '▾'}</span>
        </button>
        {showEarlier && <div class="flex flex-col" style={{ gap: '8px' }}>
          {earlier.map(item => <PhoneUpdate key={item.id} item={item} quiet>
            {item.url && <div class="ph-acts"><a class="ph-link" href={item.url} target="_blank" rel="noopener">Open ↗</a></div>}
          </PhoneUpdate>)}
        </div>}
      </>}
    </div>
  </>
}
