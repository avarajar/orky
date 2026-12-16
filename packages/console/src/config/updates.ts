import type { SourceStatus, StoredUpdate, UpdateSource, UpdatesView } from '@forge-dev/core'

export const SOURCE_NAMES: Record<UpdateSource, string> = { linear: 'Linear', notion: 'Notion', github: 'GitHub' }

export const SOURCE_ICONS: Record<UpdateSource, string> = { linear: 'i-lucide-square-kanban', notion: 'i-lucide-file-text', github: 'i-lucide-git-pull-request' }

// a source the server could not read, with the server's own words on how to fix it
export const sourceProblem = (s: SourceStatus): string | null =>
  s.state === 'ok' ? null : `${SOURCE_NAMES[s.source]} ${s.where}: ${s.detail ?? 'could not be read'}`

export interface UpdateGroups { fresh: StoredUpdate[]; earlier: StoredUpdate[] }

// the server answers newest first: new ones read oldest on top, seen and history stay newest first
export function groupUpdates(view: UpdatesView | null): UpdateGroups {
  const items = view?.items ?? []
  return {
    fresh: items.filter(i => i.state === 'new').reverse(),
    earlier: items.filter(i => i.state !== 'new'),
  }
}

// the last time any source was read, for the "checked" line
export function lastChecked(view: UpdatesView | null): string | null {
  const times = (view?.sources ?? []).map(s => s.checkedAt).filter((t): t is string => !!t).sort()
  return times.at(-1) ?? null
}
