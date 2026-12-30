import { type FunctionComponent, type ComponentChildren } from 'preact'
import { useLayoutEffect, useRef } from 'preact/hooks'
import { createPortal } from 'preact/compat'

interface ModalProps {
  open: boolean
  title: string
  onClose: () => void
  footer?: ComponentChildren
  width?: number
  children: ComponentChildren
}

export const CloseButton: FunctionComponent<{ onClick: () => void; label?: string }> = ({ onClick, label = 'Close' }) => (
  <button
    type="button"
    aria-label={label}
    class="ui-close"
    onClick={onClick}
  >
    <span class="i-lucide-x" aria-hidden="true" style={{ width: '16px', height: '16px' }} />
  </button>
)

export const Modal: FunctionComponent<ModalProps> = ({
  open, title, onClose, footer, width = 540, children
}) => {
  const panel = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    if (!open) return
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (!panel.current?.contains(document.activeElement)) panel.current?.focus({ preventScroll: true })
    return () => { if (opener?.isConnected) opener.focus({ preventScroll: true }) }
  }, [open])

  useLayoutEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  // on body, so a parent with a blur or transform cannot trap the fixed overlay
  return createPortal(
    <div
      class="fixed inset-0 z-[55] flex items-start justify-center overflow-auto"
      style={{ background: 'var(--scrim)', padding: 'min(9vh, 72px) 12px 12px' }}
      onClick={onClose}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        class="ui-dialog flex flex-col overflow-hidden outline-none"
        style={{ width: `min(${width}px, 100%)` }}
        onClick={(e) => e.stopPropagation()}
      >
        <div class="flex items-center gap-2.5 shrink-0" style={{ padding: '20px 18px 8px 24px' }}>
          <h2 class="ui-title flex-1">{title}</h2>
          <CloseButton onClick={onClose} />
        </div>
        <div class="overflow-auto min-h-0" style={{ padding: '8px 24px 20px', overscrollBehavior: 'contain' }}>{children}</div>
        {footer && (
          <div class="flex items-center flex-wrap gap-2 shrink-0" style={{ padding: '12px 24px 20px' }}>
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}
