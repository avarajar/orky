import { fullTitle } from '../config/words.js'
import { type FunctionComponent } from 'preact'
import { signal } from '@preact/signals'
import { setTheme, theme } from '../shell.js'
import { OrkyMark } from '../components/OrkyMark.js'
import { getHarnessStyle } from '../config/types.js'
import { tightest } from '../config/limits.js'
import { modulePage, PAGES } from '../config/pages.js'
import { addModuleOpen, modules, sidebarModules } from '../hooks/useModules.js'

import { usage } from '../hooks/useUsage.js'
import { accounts, byUrgency, groupOf, needs, projects, sessionOf, sessionsIn, STATE_WORD, type ProjectView, type SessionView } from '../state/live.js'
import { dialog, focusComposer, go, HOME, route, slim, toggleSide, toPage, toProject, toSession } from '../state/nav.js'
import { kept } from '../state/storage.js'
import { Icon, type IconName } from './Icon.js'
import { openActions, projectItems, sessionItems } from './menus.js'
import { Fresh, Glyph, IconButton, Kbd, KindIcon, SessionName, Ring, Tile } from './pieces.js'
import { ModuleMarks, moduleNote, moduleOff } from './ModuleMarks.js'

const query = signal('')
const account = signal<string>(kept.get('sidebar-account', ''))
// projects showing every quiet session, not just the last three
const unfolded = signal<ReadonlySet<string>>(new Set())
const everyProject = signal(false)

const NEAR_MS = 14 * 864e5
const QUIET_SHOWN = 3

const NavButton: FunctionComponent<{ k: string; icon: IconName; label: string; on?: boolean; keys?: string; title?: string; off?: boolean; run: () => void }> = ({ k, icon, label, on, keys, title, off, run, children }) => (
  <button type="button" class={`o-nav ${on ? 'o-on' : ''}`} data-k={k} data-row title={title ?? (slim.value ? label : undefined)} aria-label={slim.value ? label : undefined}
    aria-current={on ? 'page' : undefined} style={off ? { opacity: .5 } : undefined} onClick={run}>
    <Icon name={icon} /><span class="o-n">{label}</span>{children}{keys && <Kbd>{keys}</Kbd>}
  </button>
)

const SessionRow: FunctionComponent<{ s: SessionView; on: boolean }> = ({ s, on }) => {
  const quiet = groupOf(s) === 'quiet'
  const menu = (e: MouseEvent) => openActions(e, fullTitle(s), sessionItems(s))
  return (
    <div class="o-sw">
      <button type="button" class={`o-s ${quiet ? 'o-q' : ''} ${on ? 'o-on' : ''}`} data-row data-k={`row-${s.id}`} aria-current={on ? 'page' : undefined}
        title={`${fullTitle(s)}. ${s.says}, ${s.since}`} onContextMenu={menu} onClick={() => go(toSession(s.id))}>
        <KindIcon kind={s.kind} /><span class="o-t"><SessionName s={s} /></span>
        {quiet
          ? <><span class="o-r o-age">{s.since}</span><span class="o-r o-out">{s.says}</span></>
          : <span class="o-r"><Fresh s={s} /><Glyph state={s.state} said /></span>}
      </button>
      <IconButton class="o-dots" icon="dots" label={`More for ${fullTitle(s)}`} hint="More" aria-haspopup="menu" onClick={menu} />
    </div>
  )
}

const Sessions: FunctionComponent<{ p: ProjectView; active: string | null }> = ({ p, active }) => {
  const all = sessionsIn(p.id)
  const quiet = all.filter(s => groupOf(s) === 'quiet').sort((a, b) => b.at - a.at)
  const open = unfolded.value.has(p.id)
  const shown = quiet.filter((s, i) => open || i < QUIET_SHOWN || s.id === active)
  const awake = (['need', 'ready', 'work'] as const).flatMap(g => all.filter(s => groupOf(s) === g))
  const toggle = () => {
    const next = new Set(unfolded.value)
    if (!next.delete(p.id)) next.add(p.id)
    unfolded.value = next
  }
  return (
    <div class="o-kids" role="group" aria-label={`Sessions in ${p.id}`}>
      {all.length === 0 && <p class="o-lead">No open sessions.</p>}
      {[...awake, ...shown].map(s => <SessionRow key={s.id} s={s} on={s.id === active} />)}
      {quiet.length > QUIET_SHOWN && (
        <div class="o-more"><button type="button" aria-expanded={open} onClick={toggle}>{open ? 'Show fewer' : `${quiet.length - QUIET_SHOWN} older`}</button></div>
      )}
    </div>
  )
}

const attention = (p: ProjectView): SessionView | undefined => {
  const all = sessionsIn(p.id)
  return all.filter(needs).sort(byUrgency)[0] ?? all.find(s => s.state === 'unread') ?? all.find(s => s.state === 'working')
}

const Project: FunctionComponent<{ p: ProjectView; here: string | null; active: string | null }> = ({ p, here, active }) => {
  const open = here === p.id
  const on = open && !active
  const says = attention(p)
  const menu = (e: MouseEvent) => openActions(e, p.id, projectItems(p))
  return (
    <div class={`o-proj ${open ? 'o-open' : ''}`}>
      <div class="o-ph">
        <button type="button" class={`o-p ${on ? 'o-on' : ''} ${says ? '' : 'o-dim'}`} data-row data-k={`p-${p.id}`} title={slim.value ? p.id : undefined}
          aria-label={says ? `${p.id}, ${STATE_WORD[says.state].toLowerCase()}` : p.id} aria-current={on ? 'page' : undefined} onContextMenu={menu} onClick={() => go(toProject(p.id))}>
          <Tile project={p} /><span class="o-n">{p.id}</span>{(slim.value || !open) && says && <Glyph state={says.state} />}
        </button>
        {!slim.value && <IconButton class={`o-dots ${open ? 'o-by' : ''}`} icon="dots" label={`More for ${p.id}`} hint="More" aria-haspopup="menu" onClick={menu} />}
        {open && !slim.value && <IconButton class="o-s-new" icon="plus" label={`New session in ${p.id}`} hint="New session (N)" onClick={() => go(toProject(p.id), { then: focusComposer })} />}
      </div>
      {open && !slim.value && <Sessions p={p} active={active} />}
    </div>
  )
}

const PageList: FunctionComponent<{ here: string }> = ({ here }) => (
  <>
    <div class="o-grp"><h2>Pages</h2></div>
    {PAGES.map(p => <NavButton key={p.id} k={`pg-${p.id}`} icon={p.icon} label={p.label} on={here === p.id} run={() => go(toPage(p.id))} />)}
    <div class="o-grp"><h2>Modules</h2><IconButton icon="plus" label="Add a module" onClick={() => { addModuleOpen.value = true }} /></div>
    {sidebarModules(modules.value).map(m => (
      <NavButton key={m.id} k={`pg-module-${m.id}`} icon="module" label={m.displayName} on={here === modulePage(m.id)} off={moduleOff(m)} title={moduleNote(m)} run={() => go(toPage(modulePage(m.id)))}><ModuleMarks m={m} /></NavButton>
    ))}
  </>
)

const Foot: FunctionComponent = () => {
  const answer = usage.value
  const limit = answer && 'usage' in answer ? tightest(answer.usage) : null
  const percent = limit ? Math.round(limit.window.percent) : 0
  const dark = theme.value === 'dark'
  return (
    <div class="o-foot">
      {limit && (
        <button type="button" class="o-nav o-limit" data-k="limits" onClick={() => { dialog.value = { type: 'limits' } }}
          title={`${getHarnessStyle(limit.harness).label}, ${limit.account}: ${percent}% of its ${limit.window.label} limit used`}
          aria-label={`Limits. ${getHarnessStyle(limit.harness).label} for ${limit.account} has used ${percent}% of its ${limit.window.label} limit`}>
          <Ring percent={percent} /><span class="o-n">{percent}% of {limit.window.label} limit</span>
        </button>
      )}
      <IconButton icon="pages" k="pages" label="Pages and modules" hint="Pages and modules (M)" keys="M" onClick={() => { dialog.value = { type: 'menu' } }} />
      <IconButton icon={dark ? 'sun' : 'moon'} k="theme" label={dark ? 'Change to day' : 'Change to night'} hint={`${dark ? 'Change to day' : 'Change to night'} (⌘J)`} onClick={() => setTheme(dark ? 'light' : 'dark')} />
    </div>
  )
}

export const Sidebar: FunctionComponent = () => {
  const r = route.value
  const active = r.v === 'session' ? r.id : null
  const here = r.v === 'project' ? r.id : active ? sessionOf(active)?.project ?? null : null
  const list = projects.value
  const words = slim.value ? [] : query.value.toLowerCase().split(/\s+/).filter(Boolean)
  const own = accounts.value.includes(account.value) ? account.value : ''
  const found = list.filter(p => (!words.length && here === p.id)
    || ((!own || p.account === own) && words.every(w => `${p.id} ${p.title} ${p.type ?? ''}`.toLowerCase().includes(w))))
  // near: something happened in it in two weeks, or you are in it
  const isNear = (p: ProjectView) => words.length > 0 || here === p.id || Date.now() - p.last < NEAR_MS
  const near = found.filter(isNear)
  const far = found.filter(p => !isNear(p))
  const row = (p: ProjectView) => <Project key={p.id} p={p} here={here} active={active} />

  return (
    <nav class="o-side" aria-label="Projects">
      <div class="o-sh">
        <button type="button" class="o-mark" aria-label="Orky, home" onClick={() => go(HOME)}><OrkyMark /><span class="o-n">Orky</span></button>
        <IconButton icon="search" k="find" label="Search everything" hint="Search everything (/)" keys="/" onClick={() => { dialog.value = { type: 'palette' } }} />
        <IconButton icon="menu" k="slim" label={slim.value ? 'Show the sidebar' : 'Hide the sidebar'} hint={`${slim.value ? 'Show' : 'Hide'} the sidebar ([)`} keys="[" aria-expanded={!slim.value} onClick={toggleSide} />
      </div>
      <div class="o-scroll" data-scroll="side">
        <NavButton k="home" icon="home" label="Home" keys="0" on={r.v === 'home'} run={() => go(HOME)} />
        <NavButton k="sessions" icon="all" label="All sessions" on={r.v === 'sessions'} run={() => go({ v: 'sessions' })} />
        <div class="o-grp"><h2>Projects</h2><IconButton icon="plus" k="new" label="Add a project" hint="Add a project (P)" keys="P" onClick={() => { dialog.value = { type: 'add-project' } }} /></div>
        {!slim.value && list.length > 6 && (
          <div class="o-pfind">
            <Icon name="search" />
            <input class="o-field" data-k="pq" type="text" value={query.value} placeholder="Filter" aria-label="Filter projects" onInput={(e) => { query.value = e.currentTarget.value }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && words.length && found[0]) { query.value = ''; go(toProject(found[0].id)) }
                if (e.key === 'Escape' && query.value) { e.preventDefault(); e.stopPropagation(); query.value = '' }
              }} />
            {accounts.value.length > 1 && (
              <select class={`o-pick o-bare ${own ? 'o-set' : ''}`} aria-label="Account" title="Account" value={own} onChange={(e) => { account.value = e.currentTarget.value; kept.set('sidebar-account', account.value) }}>
                <option value="">All accounts</option>
                {accounts.value.map(a => <option key={a} value={a}>{a}</option>)}
              </select>
            )}
          </div>
        )}
        {near.length === 0 && (words.length > 0 || far.length === 0) && <p class="o-lead">{list.length ? 'No project matches.' : 'No projects yet.'}</p>}
        {near.map(row)}
        {far.length > 0 && (
          <button type="button" class="o-nav o-plain o-rest-p" aria-expanded={everyProject.value} onClick={() => { everyProject.value = !everyProject.value }}>
            <span class="o-n">{slim.value ? `+${far.length}` : everyProject.value ? 'Show fewer' : `${far.length} more`}</span>
          </button>
        )}
        {everyProject.value && far.map(row)}
        {r.v === 'page' && <PageList here={r.id} />}
      </div>
      <Foot />
    </nav>
  )
}
