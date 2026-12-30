import { type FunctionComponent, type ComponentChildren } from 'preact'
import { Badge } from './Badge.js'

export interface DataListItem {
  id: string
  title: string
  subtitle?: string
  badge?: { label: string; color?: string }
  trailing?: ComponentChildren
}

interface DataListProps {
  items: DataListItem[]
  loading?: boolean
  onItemClick?: (id: string) => void
}

const DataListRow: FunctionComponent<{
  item: DataListItem
  onItemClick?: (id: string) => void
}> = ({ item, onItemClick }) => {
  const open = onItemClick ? () => onItemClick(item.id) : undefined
  return (
    <div
      class={`ui-item${open ? ' ui-item-open' : ''}`}
      role={open ? 'button' : undefined}
      tabIndex={open ? 0 : undefined}
      onClick={open}
      onKeyDown={open ? (e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); open() } } : undefined}
    >
      <div class="min-w-0 flex-1">
        <div class="truncate" style={{ fontSize: '14px', fontWeight: 500 }}>{item.title}</div>
        {item.subtitle && (
          <div class="truncate" style={{ fontSize: '13px', color: 'var(--ink-3)' }}>{item.subtitle}</div>
        )}
      </div>
      {item.badge && <Badge label={item.badge.label} color={item.badge.color} variant="tint" />}
      {item.trailing}
    </div>
  )
}

export const DataList: FunctionComponent<DataListProps> = ({ items, loading, onItemClick }) => {
  if (loading) {
    return (
      <div class="space-y-2">
        {[1, 2, 3].map(i => (
          <div key={i} class="h-12 animate-pulse" style={{ borderRadius: '12px', background: 'var(--fill)' }} />
        ))}
      </div>
    )
  }

  if (items.length === 0) return null

  return (
    <div class="ui-group ui-list">
      {items.map(item => (
        <DataListRow key={item.id} item={item} onItemClick={onItemClick} />
      ))}
    </div>
  )
}
