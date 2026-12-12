import { type FunctionComponent } from 'preact'
import { useEffect } from 'preact/hooks'
import { Tabs, ToggleSwitch, showToast } from '@forge-dev/ui'
import { theme, setTheme, sidebarOpen } from '../shell.js'
import { forgeVersion, loadForgeVersion } from '../hooks/useForgeVersion.js'
import { skills } from '../hooks/useSkills.js'
import { Dot } from './Dot.js'
import { Key } from './Key.js'
import { navOn, soft } from '../config/types.js'
import { ProjectNav, type ProjectNavItem } from './ProjectNav.js'
import { notificationsSupported, notifySessions, setNotifySessions } from '../state/notifications.js'
import { addModuleOpen, modules, moduleWarning, sidebarModules } from '../hooks/useModules.js'
import { OrkyMark } from './OrkyMark.js'
import { moduleCounts } from '../hooks/useModuleNotifications.js'
import { infra, watchInfra } from '../hooks/useInfra.js'
import { formatBytes, infraBadge } from '../config/infra.js'

export type BuiltinView = 'list' | 'accounts' | 'agents' | 'skills' | 'prototypes' | 'qa' | 'memory' | 'infra' | 'phone'
export type View = BuiltinView | `module:${string}`

export const NAV: Array<{ view: BuiltinView; label: string; glyph: string }> = [
  { view: 'list', label: 'Tasks', glyph: 'T' },
  { view: 'accounts', label: 'Accounts', glyph: 'A' },
  { view: 'agents', label: 'Agents', glyph: 'G' },
  { view: 'skills', label: 'Skills', glyph: 'S' },
  { view: 'prototypes', label: 'Prototypes', glyph: 'P' },
  { view: 'qa', label: 'QA', glyph: 'Q' },
  { view: 'memory', label: 'Memory', glyph: 'M' },
  { view: 'infra', label: 'Infra', glyph: 'I' },
  { view: 'phone', label: 'Phone', glyph: 'O' },
]

export interface SidebarProps {
  view: View
  counts: Partial<Record<BuiltinView, number | null>>
  projects: ProjectNavItem[]
  accounts: string[]
  selectedProject: string | null
  // sessions that need the person, shown beside the Tasks count
  need: number
  onNavigate: (view: View) => void
  onSelectProject: (project: string) => void
  onAddProject: () => void
  onSearch?: () => void
}

const rowBase = 'flex items-center w-full text-left cursor-pointer transition-colors duration-140 hover:bg-elev'

// the selected row is a lit card with a faint ring
const rowStyle = (on: boolean) => ({
  gap: '10px', height: '34px', padding: '0 10px', fontSize: '13.5px', fontWeight: on ? 600 : 500,
  borderRadius: 'var(--r-sm)', border: 0, color: on ? 'var(--ink)' : 'var(--ink-2)',
  ...(on ? navOn : { background: 'transparent', boxShadow: 'none' }),
})

const tile = (on: boolean) => ({
  width: '18px', height: '18px', borderRadius: 'var(--r-xs)', fontSize: '11px', fontWeight: 600,
  background: on ? soft('--blue', 18) : 'transparent', color: on ? 'var(--blue)' : 'var(--ink-3)',
})

const NAV_ICON: Record<BuiltinView, string> = {
  list: 'i-lucide-list',
  accounts: 'i-lucide-users',
  agents: 'i-lucide-bot',
  skills: 'i-lucide-star',
  prototypes: 'i-lucide-monitor',
  qa: 'i-lucide-shield-check',
  memory: 'i-lucide-brain',
  infra: 'i-lucide-container',
  phone: 'i-lucide-smartphone',
}

const Label: FunctionComponent = ({ children }) => (
  <span style={{ display: 'block', fontSize: '12px', fontWeight: 500, color: 'var(--ink-3)' }}>{children}</span>
)

// one entry per module view; disabled ones stay listed with their reason
const ModuleNav: FunctionComponent<{ view: View; onNavigate: (view: View) => void }> = ({ view, onNavigate }) => {
  const list = sidebarModules(modules.value)
  const counts = moduleCounts.value
  const add = () => { sidebarOpen.value = false; addModuleOpen.value = true }
  return (
    <nav class="flex flex-col sb-section" style={{ gap: '2px' }} aria-label="Modules">
      <div class="flex items-center justify-between" style={{ padding: '0 10px 6px' }}>
        <Label>Modules</Label>
        <button type="button" aria-label="Add a module" title="Add a module" class="grid place-items-center cursor-pointer" style={{ border: 0, background: 'none', color: 'var(--ink-3)', padding: '0 2px' }} onClick={add}>
          <span class="i-lucide-plus" style={{ width: '14px', height: '14px' }} />
        </button>
      </div>
      {list.length === 0 && (
        <button type="button" class={rowBase} style={{ ...rowStyle(false), color: 'var(--ink-3)' }} onClick={add}>
          <span class="i-lucide-package-plus shrink-0" style={{ width: '15px', height: '15px' }} />
          <span class="flex-1 sb-label truncate">Add a module</span>
        </button>
      )}
      {list.map(m => {
        const target: View = `module:${m.id}`
        const on = view === target
        const off = m.state !== 'enabled'
        const warning = off ? null : moduleWarning(m)
        const c = counts[m.id]
        return (
          <button
            key={`${m.id}-${m.source}`}
            type="button"
            aria-current={on ? 'page' : undefined}
            title={off ? `${m.displayName} is disabled: ${m.reason ?? ''}` : warning ?? m.displayName}
            class={rowBase}
            style={{ ...rowStyle(on), opacity: off ? 0.5 : 1 }}
            onClick={() => onNavigate(target)}
          >
            <span class="grid place-items-center shrink-0" style={tile(on)}>{m.displayName.charAt(0).toUpperCase()}</span>
            <span class="flex-1 sb-label truncate">{m.displayName}</span>
            {warning && <span class="sb-label" aria-label="Has a warning" style={{ width: '6px', height: '6px', borderRadius: '50%', background: 'var(--state-wait)' }} />}
            {c && c.attention > 0 && (
              <span class="flex items-center sb-label" aria-label={`${c.attention} need you`} style={{ gap: '4px' }}>
                <Dot size={6} shape="diamond" color="var(--state-err)" />
                <span class="mono num" style={{ fontSize: '11px', fontWeight: 600, color: 'var(--state-err)' }}>{c.attention}</span>
              </span>
            )}
            {c && c.badge > 0 && <span class="mono sb-label" style={{ fontSize: '11px', color: 'var(--ink-3)' }}>{c.badge}</span>}
          </button>
        )
      })}
    </nav>
  )
}

const NotifySwitch: FunctionComponent = () => (
  <label class="flex items-center justify-between" style={{ gap: '8px', padding: '0 9px', fontSize: '12px', color: 'var(--ink-2)' }}>
    <span class="sb-label">Notify when waiting</span>
    <ToggleSwitch
      checked={notifySessions.value}
      label="Notify me when a session or module needs me"
      onChange={(on) => {
        void setNotifySessions(on).then((ok) => { if (!ok) showToast('The browser blocked notifications for Orky', 'error') })
      }}
    />
  </label>
)

export const Sidebar: FunctionComponent<SidebarProps> = ({
  view, counts, projects, accounts, selectedProject, need, onNavigate, onSelectProject, onAddProject, onSearch,
}) => {
  const version = forgeVersion.value
  const nav = NAV.map(n => ({ ...n, count: n.view === 'skills' ? skills.value?.length ?? null : counts[n.view] ?? null }))
  useEffect(() => { loadForgeVersion().catch(() => {}) }, [])
  useEffect(() => { watchInfra() }, [])
  const infraHint = infraBadge(infra.value)
  return (
  <aside
    class={`forge-sidebar flex flex-col${sidebarOpen.value ? ' open' : ''}`}
    aria-label="Sidebar"
    style={{
      position: 'sticky', top: 0, height: '100vh', overflowY: 'auto', overscrollBehavior: 'contain',
      gap: '18px', padding: '16px 12px 14px', background: 'var(--glass)', boxShadow: 'inset -1px 0 0 var(--hair)',
    }}
  >
    <div role="button" tabIndex={0} aria-label="Orky, go to tasks" class="flex items-center cursor-pointer" style={{ gap: '10px', padding: '2px 8px' }}
      onClick={() => onNavigate('list')}
      onKeyDown={(e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') onNavigate('list') }}
    >
      <OrkyMark size={26} />
      <span class="sb-label" style={{ fontFamily: 'var(--serif)', fontSize: '19px', fontWeight: 700, letterSpacing: '-0.02em', lineHeight: 1 }}>Orky</span>
      <span class="flex-1 sb-label" />
      {version && <span class="mono sb-label" style={{ fontSize: '11px', color: 'var(--ink-3)' }} title="Orky version">{version}</span>}
    </div>

    {onSearch && (
      <button
        type="button"
        class="flex items-center text-left cursor-pointer transition-colors duration-140 text-ink2 hover:text-ink"
        style={{ gap: '8px', height: '34px', padding: '0 10px', borderRadius: 'var(--r-sm)', border: 0, background: 'var(--well)', boxShadow: 'inset 0 0 0 1px var(--hair)', fontSize: '13px' }}
        onClick={onSearch}
        aria-label="Search (⌘K)"
      >
        <span class="i-lucide-search shrink-0" style={{ width: '14px', height: '14px', color: 'var(--ink-3)' }} />
        <span class="flex-1 sb-label" style={{ color: 'var(--ink-3)' }}>Search</span>
        <span class="sb-label"><Key>⌘K</Key></span>
      </button>
    )}

    <nav class="flex flex-col" style={{ gap: '2px' }} aria-label="Sections">
      {nav.map(n => {
        const on = view === n.view
        return (
          <button
            key={n.view}
            type="button"
            aria-current={on ? 'page' : undefined}
            title={n.label}
            class={rowBase}
            style={rowStyle(on)}
            onClick={() => onNavigate(n.view)}
          >
            <span aria-hidden="true" class={`${NAV_ICON[n.view]} shrink-0`} style={{ width: '16px', height: '16px', color: on ? 'var(--blue)' : 'var(--ink-3)' }} />
            <span class="flex-1 sb-label">{n.label}</span>
            {n.view === 'list' && n.count !== null && need > 0 ? (
              <span class="mono num sb-label" style={{ fontSize: '11px', color: 'var(--ink-3)' }} title={`${need} need you · ${n.count} tasks`}>
                <span class="inline-flex items-center" style={{ gap: '6px', color: 'var(--state-perm)', fontWeight: 600 }}><Dot size={7} shape="diamond" color="var(--state-perm)" />{need}</span> · {n.count}
              </span>
            ) : n.view === 'infra' ? infraHint && (
              <span
                class="mono num sb-label"
                title={`${infraHint.count} stacks to stop or remove · ${formatBytes(infra.value?.report?.totals.reclaimable ?? 0)} to free`}
                style={{ fontSize: '11px', fontWeight: infraHint.warm ? 600 : 400, color: infraHint.warm ? 'var(--state-wait)' : 'var(--ink-3)' }}
              >
                {infraHint.warm ? formatBytes(infra.value?.report?.totals.reclaimable ?? 0) : infraHint.count}
              </span>
            ) : n.count !== null && <span class="mono num sb-label" style={{ fontSize: '11px', color: 'var(--ink-3)' }}>{n.count}</span>}
          </button>
        )
      })}
    </nav>

    <ModuleNav view={view} onNavigate={onNavigate} />

    <ProjectNav projects={projects} accounts={accounts} selected={selectedProject} onSelect={onSelectProject} onAdd={onAddProject} />

    <div class="flex flex-col" style={{ marginTop: 'auto', flex: 'none', gap: '8px' }}>
      {notificationsSupported && <div class="sb-section"><NotifySwitch /></div>}
      <div class="sb-section">
        <Tabs
          fill
          size="xs"
          label="Appearance"
          tabs={[{ id: 'dark', label: 'Night' }, { id: 'light', label: 'Day' }]}
          active={theme.value}
          onChange={(id) => setTheme(id === 'light' ? 'light' : 'dark')}
        />
      </div>
    </div>
  </aside>
  )
}
