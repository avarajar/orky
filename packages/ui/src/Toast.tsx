import { type FunctionComponent } from 'preact'
import { signal } from '@preact/signals'

export interface ToastAction { label: string; run: () => void }

interface ToastMessage {
  id: string
  message: string
  type: 'success' | 'error' | 'info'
  action?: ToastAction
}

export const toasts = signal<ToastMessage[]>([])

const dismiss = (id: string) => { toasts.value = toasts.value.filter(t => t.id !== id) }

// one with an action stays longer, so there is time to press it
export function showToast(message: string, type: ToastMessage['type'] = 'info', action?: ToastAction) {
  const id = Math.random().toString(36).slice(2)
  toasts.value = [...toasts.value, { id, message, type, action }]
  setTimeout(() => dismiss(id), action ? 9000 : type === 'error' ? 7000 : 4000)
}

const DOT = {
  success: 'var(--green)',
  error: 'var(--red)',
  info: 'var(--ink-3)'
}

export const ToastContainer: FunctionComponent = () => {
  return (
    <div
      class="fixed flex flex-col items-center gap-2 z-[70]"
      style={{ top: 'var(--toast-top, 18px)', left: '50%', transform: 'translateX(-50%)', width: 'max-content', maxWidth: 'calc(100vw - 24px)', pointerEvents: 'none' }}
      role="status"
      aria-live="polite"
    >
      {toasts.value.map(t => (
        <div
          key={t.id}
          class="flex items-center gap-2.5"
          style={{
            pointerEvents: 'auto', padding: '9px 18px', borderRadius: '20px', background: 'var(--glass-solid, var(--card))', overflowWrap: 'anywhere',
            boxShadow: 'var(--sh-float, var(--shadow-l))', fontSize: '13px', fontWeight: 500, color: 'var(--ink)', animation: 'riseIn .24s var(--ease) both',
          }}
        >
          <span class="shrink-0" style={{ width: '6px', height: '6px', borderRadius: '50%', background: DOT[t.type] }} />
          {t.message}
          {t.action && (
            <button
              type="button"
              class="cursor-pointer shrink-0"
              style={{ border: 0, background: 'none', padding: 0, marginLeft: '6px', font: 'inherit', fontWeight: 600, color: 'var(--accent)' }}
              onClick={() => { dismiss(t.id); t.action!.run() }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  )
}
