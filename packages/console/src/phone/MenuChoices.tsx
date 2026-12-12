import type { FunctionComponent } from 'preact'
import { useState } from 'preact/hooks'
import type { PermissionView } from './config.js'
import { answerChoice } from './store.js'

type MenuView = Extract<PermissionView, { kind: 'menu' }>

// a Claude Code menu (folder trust, a question Claude asks) as one button per option, its detail under it
export const MenuChoices: FunctionComponent<{ view: MenuView; project: string; sessionDir: string; since: number; showQuestion?: boolean }> = ({ view, project, sessionDir, since, showQuestion = true }) => {
  const [busy, setBusy] = useState<number | null>(null)
  const pick = async (index: number, label: string) => {
    setBusy(index)
    try { await answerChoice(project, sessionDir, { index, label }, since) } finally { setBusy(null) }
  }
  return (
    <div class="ph-menu">
      {showQuestion && view.question && <div class="ph-menu-q">{view.question}</div>}
      {view.options.map(o => (
        <button key={o.index} class="ph-btn ph-menu-opt" disabled={busy !== null} onClick={() => void pick(o.index, o.label)}>
          <b>{busy === o.index ? '…' : o.label}</b>
          {o.detail && <span>{o.detail}</span>}
        </button>
      ))}
      {view.typed && <div class="ph-hint" style={{ margin: 0 }}>To type your own answer, answer it on the Mac.</div>}
    </div>
  )
}
