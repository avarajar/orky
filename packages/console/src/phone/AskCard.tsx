import type { FunctionComponent } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import type { SessionStateEntry } from '@forge-dev/core'
import { toolAsk } from '../config/words.js'
import { ANSWER_LABEL, type PromptAnswer } from '../config/conversation.js'
import { permissionView, type PermissionView } from './config.js'
import { MenuChoices } from './MenuChoices.js'
import { navigate } from './nav.js'
import { screenPath } from './phoneApi.js'
import { answerPermission, loadPrompt, phonePrompts } from './store.js'

// what the session's open prompt offers, read once per prompt
export function usePrompt(key: string, project: string, sessionDir: string | undefined, entry: SessionStateEntry): PermissionView {
  const asks = entry.state === 'permission'
  useEffect(() => { if (asks && sessionDir) void loadPrompt(key, project, sessionDir, entry.since) }, [key, asks, entry.since])
  return permissionView(asks ? phonePrompts.value[key] : undefined)
}

export const promptTitle = (view: PermissionView, entry: SessionStateEntry): string =>
  view.kind === 'menu' ? view.question || 'Pick one' : entry.permission?.tool ? toolAsk(entry.permission.tool) : 'It asks something'

export const PromptWell: FunctionComponent<{ view: PermissionView; entry: SessionStateEntry }> = ({ view, entry }) =>
  entry.permission?.target && view.kind !== 'menu' ? <pre class="ph-well" tabIndex={0}>{entry.permission.target}</pre> : null

// brief: a card on the list, with the two answers and no more
export const PromptAnswers: FunctionComponent<{ view: PermissionView; project: string; sessionDir: string; since: number; brief?: boolean }> = ({ view, project, sessionDir, since, brief }) => {
  const [busy, setBusy] = useState(false)
  const answer = async (a: PromptAnswer) => {
    setBusy(true)
    try { await answerPermission(project, sessionDir, a) } finally { setBusy(false) }
  }
  if (view.kind === 'menu') return <MenuChoices view={view} project={project} sessionDir={sessionDir} since={since} />
  if (view.kind === 'elsewhere') {
    return (
      <>
        <p class="ph-note">The phone cannot answer this kind of prompt. Answer it on the Mac.</p>
        <div class="ph-acts"><button type="button" class="ph-btn" onClick={() => navigate(screenPath(project, sessionDir))}>See what it asks</button></div>
      </>
    )
  }
  const offered: PromptAnswer[] = view.kind === 'answer' ? view.answers : []
  const drawn: PromptAnswer[] = brief || view.kind === 'loading' ? ['allow', 'deny'] : offered
  return (
    <div class="ph-acts">
      {drawn.map(a => (
        <button key={a} type="button" class={a === 'allow' ? 'ph-btn main' : a === 'allow-session' ? 'ph-btn wide' : 'ph-btn'}
          disabled={busy || !offered.includes(a)} onClick={() => void answer(a)}>{ANSWER_LABEL[a]}</button>
      ))}
    </div>
  )
}
