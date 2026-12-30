import { sourceProblem } from '../config/updates.js'
import type { IconName } from '../shell/Icon.js'
import { hasGit, updateViews, type SessionView } from '../state/live.js'
import { paneOf, type PaneName } from '../state/nav.js'

export type TabName = Exclude<PaneName, 'agent'>
export interface PaneTab { name: TabName; label: string; keys: string; icon: IconName }

const TABS: Record<TabName, PaneTab> = {
  updates: { name: 'updates', label: 'Updates', keys: 'U', icon: 'bell' },
  changes: { name: 'changes', label: 'Changes', keys: 'D', icon: 'diff' },
  terminal: { name: 'terminal', label: 'Terminal', keys: 'T', icon: 'term' },
  about: { name: 'about', label: 'Session', keys: 'I', icon: 'info' },
}

export const sourcesOf = (s: SessionView) => updateViews.value[s.id]?.sources ?? []
export const brokenSource = (s: SessionView): string | null => sourcesOf(s).map(sourceProblem).find(Boolean) ?? null

export function tabsOf(s: SessionView): PaneTab[] {
  if (s.kind === 'login') return []
  const names: TabName[] = []
  if (hasGit(s) || sourcesOf(s).length) names.push('updates')
  if (hasGit(s)) names.push('changes')
  if (!s.archived) names.push('terminal')
  names.push('about')
  return names.map(n => TABS[n])
}

// news first when there is some and it is not working, else what the session is
export const firstPane = (s: SessionView): TabName => (s.fresh > 0 && s.state !== 'working' && tabsOf(s).some(t => t.name === 'updates') ? 'updates' : 'about')

export function shownPane(s: SessionView): PaneName {
  const { name } = paneOf(s.id)
  if (name === 'agent' && s.harness === 'claude') return name
  return tabsOf(s).some(t => t.name === name) ? name! : firstPane(s)
}
