import type { SourceStatus, StoredUpdate, UpdateSource, UpdatesView } from '@forge-dev/core'

export const SOURCE_NAMES: Record<UpdateSource, string> = { linear: 'Linear', notion: 'Notion', github: 'GitHub' }

export const SOURCE_ICONS: Record<UpdateSource, string> = { linear: 'i-lucide-square-kanban', notion: 'i-lucide-file-text', github: 'i-lucide-git-pull-request' }

// a source the server could not read, said the way the person can fix it
export function sourceProblem(s: SourceStatus): string | null {
  const name = `${SOURCE_NAMES[s.source]} ${s.where}`
  switch (s.state) {
    case 'ok': return null
    case 'no_connector': return `${name}: connect ${SOURCE_NAMES[s.source]} on claude.ai to watch it`
    case 'needs_auth': return `${name}: sign in to ${SOURCE_NAMES[s.source]} again on claude.ai`
    case 'not_connected': return `${name}: this account is not signed in to Claude`
    case 'expired': return `${name}: the account's sign-in expired; open one of its sessions to refresh it`
    default: return `${name}: ${s.detail ?? 'could not be read'}`
  }
}

export interface UpdateGroups { fresh: StoredUpdate[]; earlier: StoredUpdate[] }

// new ones first, oldest of them on top so they read in order; seen and history fold below, newest first
export function groupUpdates(view: UpdatesView | null): UpdateGroups {
  const items = view?.items ?? []
  return {
    fresh: items.filter(i => i.state === 'new').sort((a, b) => a.at.localeCompare(b.at)),
    earlier: items.filter(i => i.state !== 'new').sort((a, b) => b.at.localeCompare(a.at)),
  }
}

// the last time any source was read, for the "checked" line
export function lastChecked(view: UpdatesView | null): string | null {
  const times = (view?.sources ?? []).map(s => s.checkedAt).filter((t): t is string => !!t).sort()
  return times.at(-1) ?? null
}
