import type { FunctionComponent } from 'preact'
import { useState } from 'preact/hooks'
import type { PermissionView } from './config.js'
import { answerChoice } from './store.js'

type MenuView = Extract<PermissionView, { kind: 'menu' }>

// a Claude Code menu (folder trust, a question Claude asks) as one button per option, its detail under it
export const MenuChoices: FunctionComponent<{ view: MenuView; project: string; sessionDir: string; since: number }> = ({ view, project, sessionDir, since }) => {
  const [busy, setBusy] = useState<number | null>(null)
  const pick = async (index: number, label: string) => {
    setBusy(index)
    try { await answerChoice(project, sessionDir, { index, label }, since) } finally { setBusy(null) }
  }
  return (
    <div class="ph-choices">
      {view.options.map(o => (
        <button key={o.index} type="button" class="ph-choice" disabled={busy !== null} aria-busy={busy === o.index} onClick={() => void pick(o.index, o.label)}>
          <b>{o.label}</b>
          {o.detail && <small>{o.detail}</small>}
        </button>
      ))}
      {view.typed && <p class="ph-note">To type your own answer, answer it on the Mac.</p>}
    </div>
  )
}
