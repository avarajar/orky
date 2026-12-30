import { type ComponentChildren, type FunctionComponent } from 'preact'

export interface SegmentOption { id: string; label: ComponentChildren; class?: string; disabled?: boolean }

const STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }

// one of a few, as radio buttons: Tab reaches the picked one and the arrows move
export const Segment: FunctionComponent<{ label: string; options: SegmentOption[]; value: string; onChange: (id: string) => void; class?: string; k?: string }> = ({ label, options, value, onChange, class: cls = '', k }) => {
  const step = (e: KeyboardEvent) => {
    const by = STEP[e.key]
    const free = options.filter(o => !o.disabled)
    if (!by || !free.length) return
    e.preventDefault()
    const next = free[(free.findIndex(o => o.id === value) + by + free.length) % free.length]
    onChange(next.id)
    const buttons = (e.currentTarget as HTMLElement).querySelectorAll('button')
    buttons[options.indexOf(next)]?.focus()
  }
  return (
    <div class={`o-seg ${cls}`} role="radiogroup" aria-label={label} onKeyDown={step}>
      {options.map(o => (
        <button key={o.id} type="button" role="radio" class={o.class} data-k={k && `${k}-${o.id}`} aria-checked={o.id === value} tabIndex={o.id === value ? 0 : -1} disabled={o.disabled} onClick={() => onChange(o.id)}>{o.label}</button>
      ))}
    </div>
  )
}
