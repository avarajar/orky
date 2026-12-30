import { type FunctionComponent, type ComponentChildren } from 'preact'
import { useLayoutEffect, useRef } from 'preact/hooks'
import { createPortal } from 'preact/compat'
import { CloseButton } from './Modal.js'

interface DrawerProps {
  title: string
  onClose: () => void
  children: ComponentChildren
  /** replaces the title row; the drawer is still named by title */
  header?: ComponentChildren
  /** stays at the bottom while the body scrolls */
  footer?: ComponentChildren
  width?: number
}

// a panel that slides in from the right over a dimmed page; Escape or a click outside closes it, from its first frame;
// focus moves into it and goes back to what opened it
export const Drawer: FunctionComponent<DrawerProps> = ({ title, onClose, children, header, footer, width = 440 }) => {
  const panel = useRef<HTMLElement>(null)

  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  useLayoutEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (!panel.current?.contains(document.activeElement)) panel.current?.focus({ preventScroll: true })
    return () => { if (opener?.isConnected) opener.focus({ preventScroll: true }) }
  }, [])

  // on body, so a parent with a blur or transform cannot trap the fixed overlay
  return createPortal(
    <div
      class="fixed inset-0 z-50 flex justify-end"
      style={{ background: 'var(--scrim)', padding: '8px' }}
      onClick={onClose}
    >
      <aside
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        class="ui-drawer flex flex-col h-full outline-none overflow-hidden"
        style={{ width: `min(${width}px, 100%)` }}
        onClick={(e) => e.stopPropagation()}
      >
        {header ?? (
          <div class="flex items-center shrink-0" style={{ gap: '10px', padding: '20px 18px 8px 24px' }}>
            <h2 class="ui-title flex-1">{title}</h2>
            <CloseButton onClick={onClose} />
          </div>
        )}
        <div class="flex flex-col flex-1 min-h-0 overflow-auto" style={{ padding: '12px 24px 24px', gap: '16px', overscrollBehavior: 'contain' }}>
          {children}
        </div>
        {footer && <div class="shrink-0">{footer}</div>}
      </aside>
    </div>,
    document.body,
  )
}
