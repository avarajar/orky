import { type FunctionComponent } from 'preact'
import { dialog, type Dialog, type MenuItem } from '../../state/nav.js'
import { Dlg } from '../Dlg.js'
import { Icon } from '../Icon.js'

const STEP: Record<string, (at: number, count: number) => number> = {
  ArrowDown: at => at + 1, ArrowUp: at => (at < 0 ? -1 : at - 1), Home: () => 0, End: (_, count) => count - 1,
}

// the More menu of a project or a session
export const Actions: FunctionComponent<{ d: Extract<Dialog, { type: 'actions' }> }> = ({ d }) => {
  const move = (e: KeyboardEvent) => {
    const step = STEP[e.key]
    if (!step) return
    e.preventDefault()
    const list = [...(e.currentTarget as HTMLElement).querySelectorAll('button')]
    const next = step(list.indexOf(document.activeElement as HTMLButtonElement), list.length)
    list[(next + list.length) % list.length].focus()
  }
  // closed first: an action may open a dialog of its own
  const run = (item: MenuItem) => { dialog.value = null; item.run() }
  return (
    <Dlg title={d.label} class="o-ctx" style={{ '--x': `${Math.round(d.x)}px`, '--y': `${Math.round(d.y)}px`, '--n': d.items.length }} onClose={() => { dialog.value = null }}>
      <div role="menu" aria-label={d.label} onKeyDown={move}>
        {d.items.map((item, i) => item === 'line' ? <hr key={i} /> : (
          <button key={i} type="button" role="menuitem" class={item.danger ? 'o-bad' : ''} data-first={i === 0 ? '' : undefined} onClick={() => run(item)}>
            <Icon name={item.icon} />{item.label}
          </button>
        ))}
      </div>
    </Dlg>
  )
}
