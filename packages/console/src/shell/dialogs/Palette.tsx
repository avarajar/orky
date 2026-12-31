import { type FunctionComponent } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { listenForCommand } from '../../components/VoiceCommand.js'
import { modulePage, PAGES } from '../../config/pages.js'
import { findEntries, PALETTE_SHOWN, type PaletteEntry, type PaletteScope } from '../../config/palette.js'
import { addModuleOpen, modules, sidebarModules } from '../../hooks/useModules.js'
import { toggleTheme } from '../../shell.js'
import { groupOf, projects, sessions, STATE_WORD, type SessionView } from '../../state/live.js'
import { dialog, focusComposer, go, HOME, toPage, toProject, toSession, type Dialog } from '../../state/nav.js'
import { Dlg } from '../Dlg.js'
import { Icon, type IconName } from '../Icon.js'
import { fullTitle } from '../../config/words.js'
import { kindIcon, kindLabel } from '../pieces.js'

const SCOPES: Array<[PaletteScope, string]> = [['all', 'All'], ['sessions', 'Sessions'], ['projects', 'Projects'], ['pages', 'Pages']]

const sessionEntry = (s: SessionView): PaletteEntry => {
  const quiet = s.archived || groupOf(s) === 'quiet'
  const pr = s.kind === 'review' ? s.ticket : ''
  const facts = quiet ? [pr, s.says.toLowerCase(), s.since] : [pr, STATE_WORD[s.state].toLowerCase()]
  return {
    id: s.id, scope: 'sessions', icon: kindIcon(s.kind), label: fullTitle(s), later: quiet,
    hint: [kindLabel(s.kind), s.project, ...facts].filter(Boolean).join(', '), run: () => go(toSession(s.id)),
  }
}

function entries(): PaletteEntry[] {
  const list = sessions.value.map(sessionEntry)
  const page = (id: string, label: string, icon: IconName, hint: string): PaletteEntry => ({ id: `page ${id}`, scope: 'pages', icon, label, hint, later: true, run: () => go(toPage(id)) })
  const action = (label: string, hint: string, run: () => void, icon: IconName = 'plus'): PaletteEntry => ({ id: `do ${label}`, scope: 'all', icon, label, hint, later: true, run })
  return [
    ...list.filter(e => !e.later),
    ...projects.value.map((p): PaletteEntry => ({ id: `project ${p.id}`, scope: 'projects', icon: 'home', label: p.id, hint: p.account, run: () => go(toProject(p.id)) })),
    ...list.filter(e => e.later),
    ...PAGES.map(p => page(p.id, p.label, p.icon, p.about)),
    ...sidebarModules(modules.value).map(m => page(modulePage(m.id), m.displayName, 'module', 'Module')),
    action('New session', 'N', () => go(HOME, { then: focusComposer })),
    action('Start by voice', 'V', listenForCommand, 'mic'),
    action('Add a project', 'P', () => { dialog.value = { type: 'add-project' } }),
    action('Add an account', 'on the Accounts page', () => go(toPage('accounts'))),
    action('Add a module', 'from npm, a folder or GitHub', () => { addModuleOpen.value = true }),
    action('Limits', 'of every account', () => { dialog.value = { type: 'limits' } }, 'info'),
    action('Change between day and night', '⌘J', toggleTheme, 'sun'),
    { id: 'every session', scope: 'sessions', icon: 'all', label: 'All sessions', hint: 'with filters', run: () => go({ v: 'sessions' }) },
  ]
}

export const Palette: FunctionComponent<{ d: Extract<Dialog, { type: 'palette' }> }> = ({ d }) => {
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<PaletteScope>(d.scope ?? 'all')
  const [at, setAt] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const found = findEntries(entries(), query, scope)
  const shown = found.slice(0, PALETTE_SHOWN)
  const here = Math.max(0, Math.min(at, shown.length - 1))
  const close = () => { dialog.value = null }
  const run = (e: PaletteEntry | undefined) => { if (e) { close(); e.run() } }
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }) }, [here])

  const onKey = (e: KeyboardEvent) => {
    const by = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (by && shown.length) { e.preventDefault(); setAt((here + by + shown.length) % shown.length) }
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); run(shown[here]) }
  }
  return (
    <Dlg title="Search everything" class="o-pal" onClose={close}>
      <div class="o-q">
        <Icon name="search" />
        <input ref={input} data-first type="text" value={query} placeholder="Sessions, projects and pages" aria-label="Search everything" role="combobox" autocomplete="off" spellcheck={false}
          aria-expanded="true" aria-controls="pal-list" aria-activedescendant={shown.length ? `pal-${here}` : undefined} onKeyDown={onKey}
          onInput={(e) => { setQuery(e.currentTarget.value); setAt(0) }} />
      </div>
      <div class="o-seg" role="radiogroup" aria-label="Where to look">
        {SCOPES.map(([id, label]) => (
          <button key={id} type="button" role="radio" aria-checked={scope === id} onClick={() => { setScope(id); setAt(0); input.current?.focus() }}>{label}</button>
        ))}
      </div>
      <ul id="pal-list" role="listbox" aria-label="Results" ref={list}>
        {shown.map((e, i) => (
          <li key={e.id} role="presentation">
            <button type="button" class="o-o" role="option" id={`pal-${i}`} tabIndex={-1} aria-selected={i === here} onClick={() => run(e)}>
              <span class="o-c"><Icon name={e.icon} /></span><span class="o-t">{e.label}</span><small>{e.hint}</small>
            </button>
          </li>
        ))}
        {!shown.length && <li class="o-lead">Nothing matches. Try one word.</li>}
        {found.length > shown.length && <li class="o-lead">{found.length - shown.length} more. Keep typing to narrow it.</li>}
      </ul>
    </Dlg>
  )
}
