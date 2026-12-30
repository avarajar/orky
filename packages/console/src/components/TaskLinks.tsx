import { type FunctionComponent } from 'preact'
import { useEffect } from 'preact/hooks'
import { ticketLink } from '../config/types.js'
import { editorsInfo, loadEditors, openTaskInEditor } from '../hooks/useEditors.js'
import { reviewEntries } from '../hooks/useTaskReview.js'
import { sourcesOf } from '../session/panes.js'
import { SOURCE_NAMES } from '../config/updates.js'
import { act, isBusy } from '../state/actions.js'
import type { SessionView } from '../state/live.js'
import { Side } from './Side.js'

// the ticket or page it came from, GitHub and an editor; what cannot open says why
export const OpenIn: FunctionComponent<{ s: SessionView }> = ({ s }) => {
  useEffect(() => { void loadEditors() }, [])
  const entry = reviewEntries.value[s.id]
  const source = sourcesOf(s).find(x => x.source !== 'github')
  const ticket = ticketLink(s.cw) ?? (source ? { label: SOURCE_NAMES[source.source], url: source.url } : null)
  const github = entry?.state?.github
  // editors only open on the machine running Orky
  const editors = editorsInfo.value?.enabled ? editorsInfo.value.editors : []
  const ready = entry?.state?.workspace === 'ready'
  const why = [
    !github?.url && `GitHub: ${!entry ? 'checking the repository' : entry.error ?? (github?.url === null ? github.reason : 'it has no GitHub remote')}`,
    editors.length > 0 && !ready && `Editor: ${!entry ? 'checking the folder' : entry.state?.workspace === 'missing' ? (s.archived ? 'its folder is gone' : 'its folder is not made yet') : 'it has no folder of its own'}`,
  ].filter(Boolean)
  return (
    <Side title="Open in">
      <div class="o-acts">
        {ticket && <a class="o-btn" href={ticket.url} target="_blank" rel="noopener noreferrer">{ticket.label}</a>}
        {github?.url && <a class="o-btn" href={github.url} title={github.label} target="_blank" rel="noopener noreferrer">GitHub</a>}
        {ready && editors.map(e => <button key={e.id} type="button" class="o-btn" disabled={isBusy(`editor ${s.id}`)} onClick={() => { void act(`editor ${s.id}`, () => openTaskInEditor(s.cw, e.id)) }}>{e.label}</button>)}
      </div>
      {why.map(w => <p key={String(w)} class="o-why">{w}</p>)}
    </Side>
  )
}
