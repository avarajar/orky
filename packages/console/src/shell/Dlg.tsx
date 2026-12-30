import { type FunctionComponent } from 'preact'
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks'

export interface DlgProps {
  // its accessible name
  title: string
  onClose: () => void
  // o-pal, o-menu, o-setup…: size and place, see styles/shell.css
  class?: string
  style?: Record<string, string | number>
}

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex="0"]'
const visible = (e: HTMLElement) => e.offsetParent !== null && e.tabIndex >= 0

// not the browser's own modal dialog: toasts and the dialogs a field opens must stay usable above it
export const Dlg: FunctionComponent<DlgProps> = ({ title, onClose, class: cls = '', style, children }) => {
  const over = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  close.current = onClose

  useLayoutEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (!box.current!.contains(document.activeElement)) (box.current!.querySelector<HTMLElement>('[data-first]') ?? box.current!).focus({ preventScroll: true })
    return () => { if (opener?.isConnected && (document.activeElement === document.body || !document.activeElement)) opener.focus({ preventScroll: true }) }
  }, [])

  useEffect(() => {
    // one opened on top of this one, such as a confirmation, takes the keys
    const covered = () => [...document.querySelectorAll('[aria-modal="true"]')].some(e => !over.current!.contains(e))
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || covered()) return
      if (e.key === 'Escape') { e.preventDefault(); close.current(); return }
      if (e.key !== 'Tab') return
      const list = [...box.current!.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(visible)
      if (!list.length) { e.preventDefault(); return }
      const at = document.activeElement
      const inside = box.current!.contains(at) && at !== box.current
      if (e.shiftKey ? !inside || at === list[0] : !inside || at === list.at(-1)) {
        e.preventDefault()
        list.at(e.shiftKey ? -1 : 0)!.focus()
      }
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])

  return (
    <div class="o-over" ref={over} onMouseDown={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); onClose() } }}>
      <div class={`o-dlg o-enter ${cls}`} ref={box} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} style={style}>{children}</div>
    </div>
  )
}
