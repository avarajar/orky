import { type FunctionComponent } from 'preact'
import { showToast, ToggleSwitch } from '@forge-dev/ui'
import { formatBytes, infraBadge } from '../../config/infra.js'
import { modulePage, PAGES, type BuiltinPage } from '../../config/pages.js'
import { forgeVersion } from '../../hooks/useForgeVersion.js'
import { infra } from '../../hooks/useInfra.js'
import { addModuleOpen, modules, sidebarModules } from '../../hooks/useModules.js'

import { skills } from '../../hooks/useSkills.js'
import { accounts } from '../../state/live.js'
import { dialog, go, route, toPage } from '../../state/nav.js'
import { notificationsSupported, notifySessions, setNotifySessions } from '../../state/notifications.js'
import { Dlg } from '../Dlg.js'
import { Icon, type IconName } from '../Icon.js'
import { Kbd } from '../pieces.js'
import { ModuleMarks, moduleNote, moduleOff } from '../ModuleMarks.js'

const KEYS: Array<[string, string]> = [
  ['Answer what waits', '1 2 3'], ['Previous or next session on the bar', '⌘← ⌘→'], ['Go to an open session', '⌘1-9'], ['Take it off the bar', '⌘W W'],
  ['Home', '⌘L 0'], ['Day or night', '⌘J'], ['Next one that waits', 'Space'], ['Back to where you were', 'Esc'], ['Move and open', 'J K ↵'],
  ['Project page', 'B'], ['New session', 'N'], ['Add a project', 'P'], ['Dictate: hold, or tap to start and stop', 'Right⌥'], ['Start by voice', 'V ⇧Right⌥'], ['Pages', 'M'], ['Changes', 'D'], ['Terminal', 'T'], ['Updates', 'U'],
  ['Session details', 'I'], ['Whole width', 'F'], ['Open or close the pane', '\\'], ['Write a reply', 'R'], ['Search', '⌘K /'], ['Sidebar', '['],
]

function pageCount(id: BuiltinPage): string | null {
  if (id === 'accounts') return String(accounts.value.length)
  if (id === 'skills') return skills.value ? String(skills.value.length) : null
  if (id !== 'infra') return null
  const badge = infraBadge(infra.value)
  return badge && (badge.warm ? formatBytes(infra.value?.report?.totals.reclaimable ?? 0) : String(badge.count))
}

const Row: FunctionComponent<{ id: string; icon: IconName; label: string; title: string; off?: boolean }> = ({ id, icon, label, title, off, children }) => {
  const on = route.value.v === 'page' && route.value.id === id
  return (
    <button type="button" class={`o-nav ${on ? 'o-on' : ''}`} title={title} aria-current={on ? 'page' : undefined} style={off ? { opacity: .5 } : undefined} onClick={() => go(toPage(id))}>
      <Icon name={icon} /><span class="o-n">{label}</span>{children}
    </button>
  )
}

const notifyMe = (on: boolean) => {
  void setNotifySessions(on).then((ok) => { if (!ok) showToast('The browser blocked notifications for Orky', 'error') })
}

export const PagesMenu: FunctionComponent = () => {
  const list = sidebarModules(modules.value)
  return (
    <Dlg title="Pages and modules" class="o-menu" onClose={() => { dialog.value = null }}>
      <div class="o-dl">
        <div class="o-cols">
          <nav aria-label="Pages">
            <h2>Pages</h2>
            {PAGES.map(p => <Row key={p.id} id={p.id} icon={p.icon} label={p.label} title={p.about}>{pageCount(p.id) && <small>{pageCount(p.id)}</small>}</Row>)}
          </nav>
          <nav aria-label="Modules">
            <div class="o-mh2">
              <h2>Modules</h2>
              <button type="button" class="o-txt" onClick={() => { dialog.value = null; addModuleOpen.value = true }}>Add module</button>
            </div>
            {!list.length && <p class="o-lead">None yet.</p>}
            {list.map(m => <Row key={m.id} id={modulePage(m.id)} icon="module" label={m.displayName} off={moduleOff(m)} title={moduleNote(m) ?? m.displayName}><ModuleMarks m={m} /></Row>)}
          </nav>
        </div>
        {notificationsSupported && (
          <label class="o-notify">
            <span>Notify me when a session needs me</span>
            <ToggleSwitch checked={notifySessions.value} label="Notify me when a session or module needs me" onChange={notifyMe} />
          </label>
        )}
        <details class="o-keysec">
          <summary>Keys. Hold Option to see them in place</summary>
          <div class="o-keylist">{KEYS.map(([what, keys]) => <div key={what}>{what}<span>{keys.split(' ').map(k => <Kbd key={k}>{k}</Kbd>)}</span></div>)}</div>
        </details>
        {forgeVersion.value && <p class="o-version">Orky {forgeVersion.value}</p>}
      </div>
    </Dlg>
  )
}
