import { type FunctionComponent } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { ActionButton, Drawer, showToast } from '@forge-dev/ui'
import { errorText, postJson, requestJson } from '../config/api.js'
import { inputValue, labelStyle } from './Field.js'
import {
  changedOnly, heavyLine, initialText, isNotionUrl, lineDiff, readAgo, sameLinks, scopeUrl, startFrom, tokenLine,
  type Candidate, type ScopeKind, type ScopeView, type StartConfig, type StartLink,
} from '../config/startInstructions.js'

const box = { padding: '10px 12px', borderRadius: 'var(--r-md)', background: 'var(--card)', boxShadow: 'inset 0 0 0 1px var(--hair)' }
const hint = { fontSize: '12px', color: 'var(--ink-3)' }

const Diff: FunctionComponent<{ before: string; after: string }> = ({ before, after }) => {
  const lines = changedOnly(lineDiff(before, after))
  if (!lines.some(l => l.kind === 'add' || l.kind === 'del')) return <p style={hint}>The page has not changed since it was last read.</p>
  return (
    <pre style={{ ...box, maxHeight: '320px', overflow: 'auto', fontSize: '11.5px', lineHeight: 1.5, whiteSpace: 'pre-wrap', fontFamily: 'var(--mono)' }}>
      {lines.map((l, i) => l.kind === 'gap'
        ? <div key={i} style={{ color: 'var(--ink-3)' }}>⋯ {l.count} unchanged line{l.count === 1 ? '' : 's'}</div>
        : <div key={i} style={{ color: l.kind === 'same' ? 'var(--ink-2)' : l.kind === 'add' ? 'var(--green-ink)' : 'var(--state-err)',
            background: l.kind === 'same' ? 'transparent' : `color-mix(in srgb, var(${l.kind === 'add' ? '--green' : '--red'}) 10%, transparent)` }}>
            {l.kind === 'add' ? '+ ' : l.kind === 'del' ? '− ' : '  '}{l.text}
          </div>)}
    </pre>
  )
}

const LinkRow: FunctionComponent<{
  link: StartLink
  saved: boolean
  now: number
  candidate: Candidate | null
  refreshing: boolean
  onRefresh: () => void
  onKeep: () => void
  onDiscard: () => void
  onRemove: () => void
}> = ({ link, saved, now, candidate, refreshing, onRefresh, onKeep, onDiscard, onRemove }) => {
  const [open, setOpen] = useState(false)
  return (
    <div class="flex flex-col" style={{ ...box, gap: '8px' }}>
      <div class="flex items-start" style={{ gap: '8px' }}>
        <div class="flex-1 min-w-0 flex flex-col" style={{ gap: '2px' }}>
          <a href={link.url} target="_blank" rel="noreferrer" class="truncate" style={{ fontSize: '13px', fontWeight: 600, color: 'var(--ink)' }}>{link.title || link.url}</a>
          <span style={hint}>{saved ? readAgo(link.readAt, now) : 'save to read it'}</span>
          {link.error && <span style={{ fontSize: '12px', color: 'var(--state-err)' }}>Last read failed: {link.error}</span>}
        </div>
        <ActionButton label={refreshing ? 'Reading…' : link.snapshot ? 'Refresh' : 'Read'} variant="secondary" size="sm" loading={refreshing} disabled={!saved || Boolean(candidate)} onClick={onRefresh} />
        <ActionButton label="Remove" variant="ghost" size="sm" onClick={onRemove} />
      </div>
      {link.snapshot && !candidate && (
        <button type="button" class="cursor-pointer self-start" style={{ fontSize: '12px', color: 'var(--ink-2)', background: 'none', border: 0, padding: 0 }} aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Hide what sessions get' : 'Show what sessions get'}
        </button>
      )}
      {open && link.snapshot && !candidate && (
        <pre style={{ ...box, maxHeight: '260px', overflow: 'auto', fontSize: '11.5px', whiteSpace: 'pre-wrap', fontFamily: 'var(--mono)' }}>{link.snapshot}</pre>
      )}
      {candidate && (
        <div class="flex flex-col" style={{ gap: '8px' }}>
          <span style={labelStyle}>{candidate.previous === null ? 'What sessions would get' : 'What changed since the last read'}</span>
          <Diff before={candidate.previous ?? ''} after={candidate.snapshot} />
          <div class="flex" style={{ gap: '8px' }}>
            <ActionButton label="Keep this" variant="primary" size="sm" onClick={onKeep} />
            <ActionButton label="Discard" variant="secondary" size="sm" onClick={onDiscard} />
          </div>
        </div>
      )}
    </div>
  )
}

// the instructions every cw work session of an account or a project starts with
export const StartInstructionsDrawer: FunctionComponent<{ kind: ScopeKind; name: string; onClose: () => void }> = ({ kind, name, onClose }) => {
  const [view, setView] = useState<ScopeView | null>(null)
  const [draft, setDraft] = useState<StartConfig | null>(null)
  const [own, setOwn] = useState(false)
  const [newUrl, setNewUrl] = useState('')
  const [saving, setSaving] = useState(false)
  const [refreshing, setRefreshing] = useState<string | null>(null)
  const [candidates, setCandidates] = useState<Record<string, Candidate>>({})
  const [loadError, setLoadError] = useState<string | null>(null)
  const now = Date.now()

  const apply = (v: ScopeView) => {
    setView(v)
    setDraft({ text: initialText(v), links: v.config?.links ?? [] })
    setOwn(v.config !== null || !v.inherits)
  }

  useEffect(() => {
    requestJson<ScopeView>('GET', scopeUrl(kind, name)).then(apply, (e: unknown) => setLoadError(errorText(e)))
  }, [kind, name])

  if (loadError) return <Drawer title="Start instructions" onClose={onClose}><p style={{ fontSize: '13px', color: 'var(--state-err)' }}>{loadError}</p></Drawer>
  if (!view || !draft) return <Drawer title="Start instructions" onClose={onClose}><p style={hint}>Loading…</p></Drawer>

  const importing = kind === 'account' && view.legacy.length > 0
  const saved = view.config ?? { text: '', links: [] }
  const dirty = draft.text !== initialText(view) || !sameLinks(draft.links, saved.links) || (importing && view.config === null)
  const savedUrls = new Set(saved.links.map(l => l.url))

  const save = async () => {
    setSaving(true)
    try {
      const v = await requestJson<ScopeView>('PUT', scopeUrl(kind, name), { text: draft.text, links: draft.links.map(l => ({ url: l.url, ...(l.title ? { title: l.title } : {}) })), importLegacy: importing })
      apply(v)
      showToast('Start instructions saved', 'success')
    } catch (e) {
      showToast(errorText(e), 'error')
    } finally {
      setSaving(false)
    }
  }

  const addLink = () => {
    const url = newUrl.trim()
    if (!isNotionUrl(url)) return showToast('Paste a Notion page link', 'error')
    if (draft.links.some(l => l.url === url)) return showToast('That page is already listed', 'info')
    setDraft({ ...draft, links: [...draft.links, { url }] })
    setNewUrl('')
  }

  const refresh = async (url: string) => {
    setRefreshing(url)
    try {
      const c = await postJson<Candidate>(`${scopeUrl(kind, name)}/refresh`, { url })
      setCandidates(cs => ({ ...cs, [url]: c }))
    } catch (e) {
      showToast(errorText(e), 'error')
      requestJson<ScopeView>('GET', scopeUrl(kind, name)).then(v => { setView(v); setDraft(d => d && { ...d, links: d.links.map(l => v.config?.links.find(s => s.url === l.url) ?? l) }) }, () => {})
    } finally {
      setRefreshing(null)
    }
  }

  const settle = async (url: string, discard: boolean) => {
    try {
      const v = await postJson<ScopeView>(`${scopeUrl(kind, name)}/keep`, { url, ...(discard ? { discard: true } : {}) })
      setCandidates(({ [url]: _, ...rest }) => rest)
      setView(v)
      setDraft(d => d && { ...d, links: d.links.map(l => v.config?.links.find(s => s.url === l.url) ?? l) })
      if (!discard) showToast('Kept: new sessions get this version', 'success')
    } catch (e) {
      showToast(errorText(e), 'error')
    }
  }

  const title = `Start instructions · ${name}`

  if (!own && view.inherits) {
    return (
      <Drawer title={title} onClose={onClose}>
        <p style={{ fontSize: '13px', color: 'var(--ink-2)' }}>
          {name} uses the instructions of its account, <b>{view.inherits.account}</b>. Give it its own to replace them for this project only.
        </p>
        <p style={hint}>{tokenLine(view.composed)}</p>
        {view.composed && <pre style={{ ...box, maxHeight: '320px', overflow: 'auto', fontSize: '11.5px', whiteSpace: 'pre-wrap', fontFamily: 'var(--mono)' }}>{view.composed}</pre>}
        <div>
          <ActionButton label="Give it its own" variant="primary" size="sm" onClick={() => { setDraft(startFrom(view.inherits?.config ?? null)); setOwn(true) }} />
        </div>
        {(view.inherits.config?.links.length ?? 0) > 0 && <p style={hint}>Its own start from the account's text and links; read each link again once saved.</p>}
      </Drawer>
    )
  }

  return (
    <Drawer title={title} onClose={onClose}>
      <p style={{ fontSize: '13px', color: 'var(--ink-2)' }}>
        Every new <code>cw work</code> session {kind === 'account' ? `on ${name}` : `of ${name}`} starts with this, after CW's own steps.
        {kind === 'account' ? ' A project can replace it with its own.' : ` It replaces ${view.inherits?.account ?? 'its account'}'s instructions for this project.`}
        {' '}A resumed session gets it again only when it changed.
      </p>

      {importing && (
        <div role="status" style={{ ...box, fontSize: '12.5px', color: 'var(--ink-2)', background: 'color-mix(in srgb, var(--orange) 8%, var(--card))' }}>
          This account already had instructions in {view.legacy.map(l => l.name).join(' and ')}. Their text is below to edit or delete.
          On save those files move to <code>templates/backup/</code> and only what is here reaches sessions.
          {view.legacy.filter(l => l.name !== 'work_init.md').map(l => (
            <details key={l.name} style={{ marginTop: '8px' }}>
              <summary class="cursor-pointer">{l.name} (sent on resume)</summary>
              <pre style={{ maxHeight: '200px', overflow: 'auto', fontSize: '11.5px', whiteSpace: 'pre-wrap', fontFamily: 'var(--mono)' }}>{l.text}</pre>
            </details>
          ))}
        </div>
      )}

      <label class="flex flex-col" style={{ gap: '5px' }}>
        <span style={labelStyle}>Text</span>
        <textarea class="field" rows={10} value={draft.text} placeholder="Rules every session should follow. ${task}, ${project} and ${branch} are filled in." onInput={(e) => setDraft({ ...draft, text: inputValue(e) })} style={{ fontFamily: 'var(--mono)', fontSize: '12px' }} />
      </label>

      <div class="flex flex-col" style={{ gap: '8px' }}>
        <span style={labelStyle}>Notion pages · read once, pasted into every session, read again when you refresh</span>
        {draft.links.map(link => (
          <LinkRow
            key={link.url}
            link={link}
            saved={savedUrls.has(link.url) && !dirty}
            now={now}
            candidate={candidates[link.url] ?? null}
            refreshing={refreshing === link.url}
            onRefresh={() => { void refresh(link.url) }}
            onKeep={() => { void settle(link.url, false) }}
            onDiscard={() => { void settle(link.url, true) }}
            onRemove={() => setDraft({ ...draft, links: draft.links.filter(l => l.url !== link.url) })}
          />
        ))}
        <div class="flex" style={{ gap: '8px' }}>
          <input class="field flex-1" placeholder="https://app.notion.com/p/…" value={newUrl} onInput={(e) => setNewUrl(inputValue(e))} onKeyDown={(e) => { if (e.key === 'Enter') addLink() }} />
          <ActionButton label="Add" variant="secondary" size="sm" onClick={addLink} />
        </div>
      </div>

      <p style={hint}>{tokenLine(view.composed)}{dirty ? ' Save to update it.' : ''}</p>
      {heavyLine(view.composed) && <p role="status" style={{ ...hint, color: 'var(--state-wait)' }}>{heavyLine(view.composed)}</p>}

      <div class="flex" style={{ gap: '8px' }}>
        <ActionButton label={saving ? 'Saving…' : 'Save'} variant="primary" loading={saving} disabled={!dirty} onClick={save} />
        {kind === 'project' && view.config === null && view.inherits && (
          <ActionButton label="Keep using the account's" variant="secondary" onClick={() => { apply(view) }} />
        )}
        {kind === 'project' && view.config !== null && (
          <ActionButton label="Use the account's instead" variant="secondary" onClick={async () => {
            try {
              apply(await requestJson<ScopeView>('PUT', scopeUrl(kind, name), { text: '', links: [] }))
              showToast(`${name} uses its account's instructions again`, 'info')
            } catch (e) {
              showToast(errorText(e), 'error')
            }
          }} />
        )}
      </div>
    </Drawer>
  )
}
