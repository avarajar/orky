import { type FunctionComponent } from 'preact'

interface BadgeProps {
  label: string
  color?: string
  variant?: 'tint' | 'neutral'
  dot?: boolean
}

export const Badge: FunctionComponent<BadgeProps> = ({
  label, color = 'var(--ink-2)', variant = 'tint', dot
}) => {
  const style = variant === 'tint'
    ? { background: `color-mix(in oklab, ${color} 15%, transparent)`, color: `color-mix(in oklab, ${color} 82%, var(--ink))` }
    : { background: 'var(--fill)', color: 'var(--ink-2)' }

  return (
    <span
      class="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
      style={{ ...style, height: '20px', padding: '0 8px', borderRadius: '6px', fontSize: '12px', lineHeight: '20px', fontWeight: 500 }}
    >
      {dot && <span aria-hidden="true" style={{ width: '6px', height: '6px', borderRadius: '50%', background: color }} />}
      {label}
    </span>
  )
}
