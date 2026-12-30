import { type FunctionComponent } from 'preact'
import { ActionButton } from './ActionButton.js'

interface EmptyStateProps {
  icon?: string
  title: string
  description?: string
  action?: { label: string; onClick: () => void }
}

export const EmptyState: FunctionComponent<EmptyStateProps> = ({
  icon, title, description, action
}) => {
  return (
    <div
      class="flex flex-col items-center justify-center text-center mx-auto"
      style={{ maxWidth: '440px', padding: '56px 24px' }}
    >
      {icon && <span class={icon} aria-hidden="true" style={{ width: '28px', height: '28px', color: 'var(--ink-3)', marginBottom: '14px' }} />}
      <h3 style={{ fontSize: '17px', lineHeight: '22px', fontWeight: 600, letterSpacing: '-0.012em', marginBottom: '6px', textWrap: 'balance' }}>{title}</h3>
      {description && (
        <p style={{ fontSize: '14px', lineHeight: '20px', color: 'var(--ink-2)', maxWidth: '46ch', marginBottom: action ? '18px' : 0, textWrap: 'pretty' }}>{description}</p>
      )}
      {action && (
        <ActionButton label={action.label} variant="primary" onClick={action.onClick} />
      )}
    </div>
  )
}
