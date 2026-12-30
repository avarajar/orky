import { type FunctionComponent } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { errorText } from '../config/api.js'
import { changedOnly, heavyLine, lineDiff, readAgo, type Candidate, type ScopeKind, type StartLink } from '../config/startInstructions.js'
import { IconButton } from '../shell/pieces.js'
import { isBusy } from '../state/actions.js'
import {
  addLink, editInstructions, giveOwn, instructions, isImporting, isUnsaved, loadInstructions, readLink, saveInstructions, scopeKey, settleLink, tokenWords, useAccounts,
} from '../state/projectSetup.js'
import { plural } from '../config/words.js'
import { inputValue } from './Field.js'

const MARK = { add: '+', del: '−', same: ' ' } as const

const Read: FunctionComponent<{ found: Candidate; busy: boolean; onSettle: (discard: boolean) => void }> = ({ found, busy, onSettle }) => {
  const lines = changedOnly(lineDiff(found.previous ?? '', found.snapshot))
  const moved = lines.some(l => l.kind === 'add' || l.kind === 'del')
  return (
    <>
      <p class="o-sub">{found.previous === null ? 'Tasks would get this:' : moved ? 'What changed since the last read:' : 'The page has not changed.'}</p>
      {moved && (
        <pre class="o-well o-inp" tabIndex={0} aria-label="What it says">
          {lines.map((l, i) => <span key={i} class={`o-df o-${l.kind}`}>{l.kind === 'gap' ? `${plural(l.count, 'line')} the same` : `${MARK[l.kind]} ${l.text}`}</span>)}
        </pre>
      )}
      <div class="o-acts">
        <button type="button" class="o-btn o-main" disabled={busy} onClick={() => onSettle(false)}>Use this version</button>
        <button type="button" class="o-btn o-bare" disabled={busy} onClick={() => onSettle(true)}>Discard</button>
      </div>
    </>
  )
}

const Page: FunctionComponent<{ kind: ScopeKind; name: string; link: StartLink; saved: boolean; ready: boolean; found?: Candidate; onRemove: () => void }> = ({ kind, name, link, saved, ready, found, onRemove }) => {
  const key = scopeKey(kind, name)
  const reading = isBusy(`read ${key} ${link.url}`)
  const about = link.error ? `The last read failed: ${link.error}` : !saved ? 'Save, then read it' : link.readAt ? readAgo(link.readAt, Date.now()) : 'Never read, so tasks do not get it'
  return (
    <div class="o-pgr">
      <div class="o-mrow">
        <span class="o-ml">
          <a class="o-txt o-cut" href={link.url} target="_blank" rel="noreferrer" title={link.url}>{link.title || link.url}</a>
          <small class={link.error ? 'o-bad' : ''}>{about[0].toUpperCase() + about.slice(1)}</small>
        </span>
        <button type="button" class="o-btn" disabled={!ready || !!found || reading} title={ready ? 'An agent of the account reads the page' : 'Save first'} onClick={() => { void readLink(kind, name, link.url) }}>
          {reading ? 'Reading' : link.snapshot ? 'Read again' : 'Read it'}
        </button>
        <IconButton icon="x" label={`Remove ${link.title || link.url}`} hint="Remove this page" onClick={onRemove} />
      </div>
      {found && <Read found={found} busy={isBusy(`keep ${key} ${link.url}`)} onSettle={(discard) => { void settleLink(kind, name, link.url, discard) }} />}
      {link.snapshot && !found && (
        <details>
          <summary>What tasks get</summary>
          <pre class="o-well o-inp" tabIndex={0}>{link.snapshot}</pre>
        </details>
      )}
    </div>
  )
}

// what every new task of an account or a project reads first; what you did not save is here when you come back
export const StartInstructions: FunctionComponent<{ kind: ScopeKind; name: string; title: string; onClose: () => void }> = ({ kind, name, title, onClose }) => {
  const key = scopeKey(kind, name)
  const d = instructions.value[key]
  const [failed, setFailed] = useState('')
  useEffect(() => {
    setFailed('')
    loadInstructions(kind, name).catch((err: unknown) => setFailed(errorText(err)))
  }, [key])

  const close = <button type="button" class="o-btn" onClick={onClose}>Close</button>
  if (!d) return <><p role="status">{failed ? `They could not be read: ${failed}` : 'Reading them'}</p><div class="o-end">{close}</div></>

  const { view } = d
  const account = view.inherits?.account ?? 'its account'
  const size = view.composed.trim() ? `Every new Dev task gets about ${tokenWords(view.composed)} of this.` : 'New tasks get nothing extra yet.'
  if (!d.own) {
    return (
      <>
        <p>{title} uses the ones of its account, {account}. Its own would replace them, only in this project.</p>
        <p class="o-sub">{size}{(view.inherits?.config?.links.length ?? 0) > 0 && ' Its own start from the same text and pages. Read each page again once you save.'}</p>
        {view.composed.trim() && <pre class="o-well o-inp" tabIndex={0} aria-label="What tasks get">{view.composed}</pre>}
        <div class="o-end">{close}<button type="button" class="o-btn o-main" onClick={() => giveOwn(key)}>Give it its own</button></div>
      </>
    )
  }

  const unsaved = isUnsaved(d)
  const saving = isBusy(`save ${key}`)
  const onServer = new Set(view.config?.links.map(l => l.url))
  const heavy = heavyLine(view.composed)
  // the text of work_init.md is in the field; the others are only shown
  const others = view.legacy.filter(l => l.name !== 'work_init.md')
  return (
    <>
      <p>{kind === 'project' ? `Every new Dev task of ${title} reads this first. It replaces the account’s.` : `Every new Dev task in ${name} reads this first, unless its project has its own.`} A resumed one reads it again only when it changed.</p>
      {kind === 'account' && view.legacy.length > 0 && (
        <>
          <p class="o-sub">This account had them in {view.legacy.map(l => l.name).join(' and ')}. Saving moves those files to a backup, and tasks get only what is here.</p>
          {others.map(l => <details key={l.name}><summary>{l.name}, sent when a task resumed</summary><pre class="o-well o-inp" tabIndex={0}>{l.text}</pre></details>)}
        </>
      )}
      <label class="o-lab">Text
        <textarea class="o-field o-tall o-mono" rows={9} value={d.text} placeholder="Rules every task should follow" onInput={e => editInstructions(key, { text: inputValue(e) })} />
      </label>
      <p class="o-sub">{'${task}, ${project} and ${branch}'} are filled in for each task.</p>
      <h3>Notion pages</h3>
      {d.links.length > 0 && (
        <div class="o-group">
          {d.links.map(l => (
            <Page key={l.url} kind={kind} name={name} link={l} saved={onServer.has(l.url)} ready={onServer.has(l.url) && !unsaved} found={d.read[l.url]}
              onRemove={() => editInstructions(key, { links: d.links.filter(x => x.url !== l.url) })} />
          ))}
        </div>
      )}
      <div class="o-brf">
        <input class="o-field" value={d.url} placeholder="Paste a Notion page link" aria-label="Notion page link"
          onInput={e => editInstructions(key, { url: inputValue(e) })} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addLink(key) } }} />
        <button type="button" class="o-btn" onClick={() => addLink(key)}>Add</button>
      </div>
      <p class="o-sub" role="status">{failed ? `They could not be read again: ${failed}` : unsaved ? isImporting(view) ? 'Not moved here yet. Save to use them.' : 'Not saved yet. It stays here if you close this.' : size}</p>
      {heavy && <p class="o-sub o-warn">{heavy}</p>}
      <div class="o-end">
        {kind === 'project' && view.inherits && (
          <button type="button" class="o-btn o-bare" disabled={saving} onClick={() => { if (view.config) void saveInstructions(kind, name, '', [], `${title} uses its account’s again`); else useAccounts(key) }}>Use the account’s</button>
        )}
        {close}
        <button type="button" class="o-btn o-main" disabled={!unsaved || saving} onClick={() => { void saveInstructions(kind, name, d.text, d.links, 'New tasks start with this') }}>{saving ? 'Saving' : 'Save'}</button>
      </div>
    </>
  )
}
