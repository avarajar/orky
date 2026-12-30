import { type FunctionComponent } from 'preact'

interface Tab {
  id: string
  label: string
  count?: number | string
  disabled?: boolean
  // an icon class shown in place of the label, which stays as the accessible name
  icon?: string
}

interface TabsProps {
  tabs: Tab[]
  active: string
  onChange: (id: string) => void
  // stretch the options across the track
  fill?: boolean
  size?: 'md' | 'sm' | 'xs'
  label?: string
}

export const Tabs: FunctionComponent<TabsProps> = ({ tabs, active, onChange, fill, size = 'md', label }) => {
  return (
    <div role="tablist" aria-label={label} class={`ui-tabs ui-tabs-${size}${fill ? ' ui-tabs-fill' : ''}`}>
      {tabs.map(tab => {
        const on = active === tab.id
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={on}
            disabled={tab.disabled}
            aria-label={tab.icon ? tab.label : undefined}
            title={tab.icon ? tab.label : undefined}
            onClick={() => onChange(tab.id)}
          >
            {tab.icon ? <span class={tab.icon} aria-hidden="true" style={{ width: '14px', height: '14px' }} /> : tab.label}
            {tab.count !== undefined && (
              <span class="num" style={{ fontSize: '12px', fontWeight: 400, color: 'var(--ink-3)' }}>{tab.count}</span>
            )}
          </button>
        )
      })}
    </div>
  )
}
