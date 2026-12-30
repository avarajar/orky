import type { ComponentChildren, FunctionComponent } from 'preact'
import type { StoredUpdate } from '@forge-dev/core'
import { useEffect, useState } from 'preact/hooks'
import { signal } from '@preact/signals'
import { shortAgo } from '../config/types.js'
import { SOURCE_ICONS, SOURCE_NAMES, VERDICT_WORDS, groupUpdates, sourceProblem, updateTitle } from '../config/updates.js'
import { Icon } from '../shell/Icon.js'
import { PhoneSheet } from './bits.js'
import { loadSessionUpdates, markUpdatesSeen, phoneUpdates, sendUpdate } from './store.js'

export const updatesSheetOpen = signal(false)

// one comment or change: who or what, where, when, and its words (a changed description as its diff)
const PhoneUpdate: FunctionComponent<{ item: StoredUpdate; children?: ComponentChildren }> = ({ item, children }) => (
  <article class="ph-upd">
    <p class="ph-upd-h"><b>{updateTitle(item)}</b><span>{item.where}{item.at ? `, ${shortAgo(item.at)}` : ''}{item.edited ? ', edited' : ''}</span></p>
    {item.excerpt && <pre class="ph-well" tabIndex={0}>{`${item.excerpt.path}:${item.excerpt.line}\n${item.excerpt.lines.map(l => `${l.n}  ${l.text}`).join('\n')}`}</pre>}
    {item.context && !item.excerpt && <p class="ph-note">On {item.context}</p>}
    {item.kind === 'edit' ? <pre class="ph-well" tabIndex={0}>{item.body}</pre> : <p class="ph-upd-b">{item.body}</p>}
    {children}
  </article>
)

const OpenLink: FunctionComponent<{ item: StoredUpdate }> = ({ item }) => item.url ? <a class="ph-txt" href={item.url} target="_blank" rel="noopener">Open in {SOURCE_NAMES[item.source]}</a> : null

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

  return (
    <PhoneSheet open={open} title={fresh.length ? `${fresh.length} new` : 'Updates'} onClose={close}>
      <p class="ph-note">Nothing reaches the agent until you send it. Send pastes it into the terminal on the Mac{live ? '' : ', once the session is resumed'}.</p>
      {(view?.sources.length ?? 0) > 0 && (
        <div class="ph-group">
          {view!.sources.map(s => (
            <div key={s.key} class="ph-row still">
              <span class="ph-row-i"><i class={SOURCE_ICONS[s.source]} /></span>
              <span class="ph-row-t">
                <b>{s.title || s.where}</b>
                <small>{SOURCE_NAMES[s.source]}{s.title ? ` ${s.where}` : ''}{s.snapshot?.status ? `, ${s.snapshot.status}` : ''}{s.verdict ? `, ${VERDICT_WORDS[s.verdict].toLowerCase()}` : ''}</small>
                {s.state !== 'ok' && <small class="bad">{sourceProblem(s)}</small>}
              </span>
            </div>
          ))}
        </div>
      )}
      {!view ? <p class="ph-empty">Reading</p> : fresh.length === 0 ? <p class="ph-empty">Nothing new</p> : <>
        {fresh.map(item => (
          <PhoneUpdate key={item.id} item={item}>
            <div class="ph-acts">
              <button type="button" class="ph-btn main" disabled={busy || !live} onClick={() => void act(async () => { const sent = await sendUpdate(project, sessionDir, item.id); if (sent) close(); return sent })}>Send to agent</button>
              <button type="button" class="ph-btn" disabled={busy} onClick={() => void act(() => markUpdatesSeen(project, sessionDir, [item.id]))}>Seen</button>
            </div>
            <OpenLink item={item} />
          </PhoneUpdate>
        ))}
        {fresh.length > 1 && <button type="button" class="ph-btn bare" disabled={busy} onClick={() => void act(() => markUpdatesSeen(project, sessionDir, 'all'))}>Mark all seen</button>}
      </>}
      {earlier.length > 0 && (
        <section class="ph-sec">
          <h2 class="fold"><button type="button" aria-expanded={showEarlier} onClick={() => setShowEarlier(!showEarlier)}>Earlier<span>{earlier.length}</span><Icon name="down" /></button></h2>
          {showEarlier && earlier.map(item => <PhoneUpdate key={item.id} item={item}><OpenLink item={item} /></PhoneUpdate>)}
        </section>
      )}
    </PhoneSheet>
  )
}
