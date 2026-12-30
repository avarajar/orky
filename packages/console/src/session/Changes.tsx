import { signal } from '@preact/signals'
import { type FunctionComponent } from 'preact'
import { useEffect } from 'preact/hooks'
import { PullRequests } from '../components/PullRequests.js'
import { Side } from '../components/Side.js'
import { copyText, requestJson } from '../config/api.js'
import { unpushedCount } from '../config/review.js'
import { plural } from '../config/words.js'
import { reviewEntries } from '../hooks/useTaskReview.js'
import { pathOf, type SessionView } from '../state/live.js'
import { parseLog, parseStat, parseStatus, type ChangedFile, type Commit, type LooseFile } from './gitText.js'

interface Git { files: ChangedFile[]; loose: LooseFile[]; commits: Commit[] }
const gits = signal<Record<string, Git>>({})
const LOOSE_MAX = 60

async function loadGit(id: string): Promise<void> {
  const read = (what: string) => requestJson<{ output: string }>('GET', `/api/cw/git/${what}/${pathOf(id)}`).then(r => r.output, () => '')
  const [diff, status, log] = await Promise.all([read('diff'), read('status'), read('log')])
  gits.value = { ...gits.value, [id]: { files: parseStat(diff), loose: parseStatus(status), commits: parseLog(log) } }
}

export const Changes: FunctionComponent<{ s: SessionView }> = ({ s }) => {
  const entry = reviewEntries.value[s.id]
  const state = entry?.state
  // read again each time the review state is
  useEffect(() => { void loadGit(s.id) }, [s.id, entry?.at])
  const git = gits.value[s.id]
  const unpushed = state ? unpushedCount(state) : 0
  const sum = [s.uncommitted ? `${s.uncommitted} not committed` : 'Everything committed', s.commits ? plural(s.commits, 'commit') : '', unpushed ? `${unpushed} not pushed` : ''].filter(Boolean).join(', ')
  const files = git?.files ?? []
  const commits = git?.commits.slice(0, s.commits) ?? []
  return (
    <>
      <p class="o-sumline">{!git || !entry ? 'Reading git' : state?.workspace === 'missing' ? (s.archived ? 'Its folder is gone' : 'Its folder is not made yet') : files.length ? `${plural(s.files || files.length, 'file')} changed` : s.uncommitted ? `${plural(s.uncommitted, 'file')} not committed` : 'Nothing changed yet'}</p>
      <p class="o-sub">
        {s.branch && <button type="button" class="o-mono o-cp" title="Copy branch name" onClick={() => copyText(s.branch!, 'Branch name')}>{s.branch}</button>}
        {s.branch && s.base && <> from <span class="o-mono">{s.base}</span></>}
      </p>
      {entry?.error && <p class="o-sub o-bad">{entry.error}</p>}
      {state && state.workspace !== 'missing' && <p class="o-sub">{Boolean(s.added || s.deleted) && <><span class="o-plus">+{s.added ?? 0}</span> <span class="o-minus">-{s.deleted ?? 0}</span>. </>}{sum}</p>}
      {files.length > 0 && (
        <ul class="o-group o-flist" aria-label="Files changed">
          {files.map(f => (
            <li key={f.path} class="o-frow">
              <span class="o-mono" title={f.path}><i>{f.dir}</i>{f.name}</span>
              <span class="o-num"><span class="o-sr">Lines: </span>{f.count}</span>
              <span class="o-pm" aria-hidden="true"><i class="o-a" style={{ flex: f.plus }} /><i class="o-d" style={{ flex: f.minus }} /></span>
            </li>
          ))}
        </ul>
      )}
      {files.length > 0 && <p class="o-why">The lines themselves are in your editor or on GitHub.</p>}
      <PullRequests s={s} />
      {git && git.loose.length > 0 && (
        <Side title="Not committed" aside={String(git.loose.length)} class="o-gap">
          <ul class="o-log">{git.loose.slice(0, LOOSE_MAX).map(f => <li key={f.path}><span class="o-lw">{f.word}</span> <span class="o-mono">{f.path}</span></li>)}</ul>
          {git.loose.length > LOOSE_MAX && <p class="o-why">And {git.loose.length - LOOSE_MAX} more.</p>}
        </Side>
      )}
      {commits.length > 0 && (
        <Side title="Commits" aside={String(s.commits)} class="o-gap">
          <ul class="o-log">{commits.map(c => <li key={c.hash}><span class="o-mono">{c.hash}</span> {c.title}</li>)}</ul>
        </Side>
      )}
    </>
  )
}
