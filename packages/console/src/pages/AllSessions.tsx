import { fullTitle } from '../config/words.js'
import { type FunctionComponent } from 'preact'
import { useEffect } from 'preact/hooks'
import { doneToday, FACETS, filterSessions, isNarrowed, rowSays, type Facet, type ListState } from '../config/sessionList.js'
import { getHarnessStyle } from '../config/types.js'
import { autoApproves } from '../hooks/useAutoApprove.js'
import { Icon } from '../shell/Icon.js'
import { openActions, sessionItems } from '../shell/menus.js'
import { Fresh, Glyph, IconButton, KindTag, kindLabel, ProjectName, SessionName, Sheet, Tag, Tile } from '../shell/pieces.js'
import { Segment } from '../shell/Segment.js'
import { filters, NO_FILTERS, setFilter, setSort, sort, type SessionSort } from '../state/filters.js'
import { groupOf, hasGit, showReview, projects, ready, sessions, type SessionKind, type SessionView } from '../state/live.js'
import { go, toProject, toSession } from '../state/nav.js'
import { LostLine } from './Home.js'

const STATES: Array<[ListState, string]> = [['all', 'Open'], ['need', 'Waiting'], ['ready', 'Ready'], ['work', 'Working'], ['quiet', 'Quiet'], ['done', 'Done']]
const PICKS: Record<Facet, { all: string; label: string; name: (value: string) => string }> = {
  project: { all: 'Every project', label: 'Project', name: v => v },
  account: { all: 'Every account', label: 'Account', name: v => v },
  kind: { all: 'Every kind', label: 'Kind', name: v => kindLabel(v as SessionKind) },
  harness: { all: 'Every agent', label: 'Agent', name: v => getHarnessStyle(v).label },
}

const Row: FunctionComponent<{ s: SessionView; named: boolean }> = ({ s, named }) => {
  const { tag, says } = rowSays(s, autoApproves.value[s.id])
  const menu = (e: MouseEvent) => openActions(e, fullTitle(s), sessionItems(s))
  // what its pull request says is read once the row shows
  useEffect(() => { if (hasGit(s) && !s.archived) showReview(s.id) }, [s.id, s.archived])
  return (
    <div class="o-x" onContextMenu={menu}>
      <span class="o-gl"><Glyph state={s.state} said /></span>
      <button type="button" class="o-t" data-row data-k={`x-${s.id}`} title={`${fullTitle(s)}. ${says}. ${s.harnessName}, ${s.account}`} onClick={() => go(toSession(s.id))}>
        <span class="o-tt"><SessionName s={s} /></span>{s.kind === 'review' && !s.title.includes(s.ticket.replace('PR ', '')) && <span class="o-tk">{s.ticket}</span>}<Fresh s={s} />
      </button>
      <span class="o-hm" title={says}>{named && <><ProjectName project={s.project} />{'  '}</>}{tag && <Tag token={tag.token}>{tag.label}</Tag>} {says}</span>
      <span class="o-num o-hm"><KindTag kind={s.kind} /></span>
      <span class="o-num">{s.since}</span>
      <IconButton class="o-dots" icon="dots" label={`More for ${fullTitle(s)}`} hint="More" aria-haspopup="menu" onClick={menu} />
    </div>
  )
}

export const AllSessions: FunctionComponent = () => {
  const f = filters.value
  const { list, states, facets } = filterSessions(sessions.value, f, sort.value, groupOf)
  const narrowed = isNarrowed(f)
  const today = doneToday(sessions.value)
  const clear = () => { filters.value = { ...NO_FILTERS, state: f.state } }
  // the other states may hold what this one does not
  const elsewhere = f.state !== 'done' && !list.length && states.done > 0
  return (
    <main class="o-view o-all" tabIndex={-1} aria-label="All sessions">
      <Sheet scroll="sessions" title="All sessions">
        <div class="o-tab">
          <h1>All sessions</h1>
          <LostLine />
          <div class="o-sbar">
            <div class="o-search">
              <Icon name="search" />
              <input class="o-field" data-k="q" type="text" value={f.query} placeholder="Title, project, ticket or outcome" aria-label="Search sessions" onInput={e => setFilter({ query: e.currentTarget.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && f.query.trim() && list[0]) go(toSession(list[0].id))
                  if (e.key === 'Escape' && f.query) { e.preventDefault(); e.stopPropagation(); setFilter({ query: '' }) }
                }} />
            </div>
            <Segment class="o-states" label="Which sessions" k="f" value={f.state} onChange={id => setFilter({ state: id as ListState })}
              options={STATES.map(([id, label]) => ({ id, label: <>{label}<span class={`o-fn ${id === 'need' && states.need ? 'o-hot' : ''}`}>{states[id]}</span></> }))} />
          </div>
          <div class="o-fbar">
            {FACETS.map((k) => {
              const { all, label, name } = PICKS[k]
              if (facets[k].size < 2 && !f[k]) return null
              return (
                <select key={k} class={`o-pick ${f[k] ? 'o-set' : ''}`} aria-label={label} value={f[k]} onChange={e => setFilter({ [k]: e.currentTarget.value })}>
                  <option value="">{all}</option>
                  {[...facets[k]].sort((a, b) => name(a[0]).localeCompare(name(b[0]))).map(([v, n]) => <option key={v} value={v}>{name(v)} ({n})</option>)}
                </select>
              )
            })}
            <span class="o-gap" />
            {narrowed && <button type="button" class="o-txt" onClick={clear}>Clear filters</button>}
            <select class="o-pick o-bare" aria-label="Order" value={sort.value} onChange={e => setSort(e.currentTarget.value as SessionSort)}>
              <option value="project">By project</option>
              <option value="recent">Newest first</option>
            </select>
          </div>
          <p class="o-sr" role="status">{list.length === 1 ? '1 session' : `${list.length} sessions`}</p>
          {!list.length && (
            <div class="o-none">
              <p>{!ready.value ? 'Reading your sessions' : narrowed ? 'No session matches these filters.' : 'Nothing here right now.'}</p>
              {ready.value && (narrowed || elsewhere) && (
                <div class="o-acts">
                  {elsewhere && <button type="button" class="o-btn" onClick={() => setFilter({ state: 'done' })}>See {states.done} done</button>}
                  {narrowed && <button type="button" class="o-btn" onClick={clear}>Clear filters</button>}
                </div>
              )}
            </div>
          )}
          {sort.value === 'recent'
            ? list.length > 0 && <section class="o-block o-flat">{list.map(s => <Row key={s.id} s={s} named />)}</section>
            : projects.value.map((p) => {
              const mine = list.filter(s => s.project === p.id)
              if (!mine.length) return null
              return (
                <section key={p.id} class="o-block" aria-label={p.id}>
                  <div class="o-bh"><Tile project={p} /><button type="button" class="o-pj" onClick={() => go(toProject(p.id))}>{p.id}</button></div>
                  {mine.map(s => <Row key={s.id} s={s} named={false} />)}
                </section>
              )
            })}
          {today > 0 && f.state !== 'done' && list.length > 0 && <p class="o-quiet"><button type="button" onClick={() => setFilter({ state: 'done' })}>{today} done today</button></p>}
        </div>
      </Sheet>
    </main>
  )
}
