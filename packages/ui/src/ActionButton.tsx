import { type FunctionComponent } from 'preact'
import { useState } from 'preact/hooks'

type Variant = 'primary' | 'secondary' | 'danger' | 'destructive' | 'ghost'
type Size = 'sm' | 'md' | 'lg'

interface ActionButtonProps {
  label: string
  icon?: string
  variant?: Variant
  size?: Size
  block?: boolean
  title?: string
  disabled?: boolean
  loading?: boolean
  onClick: () => void | Promise<void>
}

export const ActionButton: FunctionComponent<ActionButtonProps> = ({
  label, icon, variant = 'primary', size = 'md', block, title, disabled, loading: externalLoading, onClick
}) => {
  const [internalLoading, setInternalLoading] = useState(false)
  const loading = externalLoading ?? internalLoading
  const inactive = Boolean(disabled || loading)

  const handleClick = async () => {
    if (inactive) return
    setInternalLoading(true)
    try {
      await onClick()
    } finally {
      setInternalLoading(false)
    }
  }

  return (
    <button
      type="button"
      class={`ui-btn ui-btn-${variant} ui-btn-${size}${block ? ' w-full' : ''}`}
      disabled={inactive}
      aria-busy={loading || undefined}
      title={title}
      onClick={handleClick}
    >
      {loading ? <span class="i-lucide-loader-2 animate-spin" aria-hidden="true" /> : icon ? <span class={icon} aria-hidden="true" /> : null}
      <span>{label}</span>
    </button>
  )
}
