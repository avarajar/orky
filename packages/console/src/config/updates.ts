import type { ReviewVerdict, SourceStatus, StoredUpdate, UpdateSource, UpdatesView } from '@forge-dev/core'

export const SOURCE_NAMES: Record<UpdateSource, string> = { linear: 'Linear', notion: 'Notion', github: 'GitHub' }

export const SOURCE_ICONS: Record<UpdateSource, string> = { linear: 'i-lucide-square-kanban', notion: 'i-lucide-file-text', github: 'i-lucide-git-pull-request' }

// a source the server could not read, with the server's own words on how to fix it
export const sourceProblem = (s: SourceStatus): string | null =>
  s.state === 'ok' ? null : `${SOURCE_NAMES[s.source]} ${s.where}: ${s.detail ?? 'could not be read'}`

export interface UpdateGroups { fresh: StoredUpdate[]; earlier: StoredUpdate[] }

// the server answers newest first, and both groups keep that order
export function groupUpdates(view: UpdatesView | null): UpdateGroups {
  const items = view?.items ?? []
  return {
    fresh: items.filter(i => i.state === 'new'),
    earlier: items.filter(i => i.state !== 'new'),
  }
}

// who or what an update is: a comment's author, or what changed on the ticket, page or pull request
export const updateTitle = (item: StoredUpdate): string =>
  item.kind === 'status' || item.kind === 'title' ? `${item.author} changed` : item.kind === 'edit' ? `${item.author} edited` : item.author

// the last time any source was read, for the "checked" line
export function lastChecked(view: UpdatesView | null): string | null {
  const times = (view?.sources ?? []).map(s => s.checkedAt).filter((t): t is string => !!t).sort()
  return times.at(-1) ?? null
}

/** the class that paints a source in its service's colours */
export const SOURCE_CLASS: Record<UpdateSource, string> = { linear: 'src-lin', notion: 'src-no', github: 'src-gh' }

export const VERDICT_WORDS: Record<ReviewVerdict, string> = { approved: 'Approved', changes_requested: 'Changes requested', review_required: 'Review required' }

export const belongsTo = (item: StoredUpdate, source: SourceStatus) => item.source === source.source && item.where === source.where

export interface SourceFacts { source: SourceStatus; unseen: number; total: number; lastAt: string | null }

// what each watched source holds: its unseen count, every comment read and the newest one's time
export function sourceFacts(view: UpdatesView | null): SourceFacts[] {
  const items = view?.items ?? []
  return (view?.sources ?? []).map(source => {
    const mine = items.filter(i => belongsTo(i, source))
    // total and last time count comments; a change to the ticket itself is not one
    const comments = mine.filter(i => !i.kind || i.kind === 'comment')
    return { source, unseen: mine.filter(i => i.state === 'new').length, total: comments.length, lastAt: comments.map(i => i.at).filter(Boolean).sort().at(-1) ?? null }
  })
}

export type FigureTone = 'new' | 'err' | 'quiet'

// amber while anything is unseen, else red when a source cannot be read, else quiet
export function figureTone(view: UpdatesView | null): FigureTone {
  if ((view?.items ?? []).some(i => i.state === 'new')) return 'new'
  return (view?.sources ?? []).some(s => s.state !== 'ok') ? 'err' : 'quiet'
}

// the right panel's one line
export function summaryLine(view: UpdatesView | null): { lead: string; rest: string } {
  const fresh = groupUpdates(view).fresh
  if (fresh.length) {
    const names = [...new Set(fresh.filter(i => !i.kind || i.kind === 'comment').map(i => i.author))]
    if (!names.length) return { lead: `${fresh.length} new`, rest: ` change${fresh.length === 1 ? '' : 's'} on the ticket` }
    const rest = names.length > 1 ? ` and ${names.length - 1} other${names.length > 2 ? 's' : ''}` : ''
    return { lead: `${fresh.length} new`, rest: ` from ${names[0]}${rest}` }
  }
  const broken = (view?.sources ?? []).find(s => s.state !== 'ok')
  if (broken) return { lead: `${SOURCE_NAMES[broken.source]} can't be read.`, rest: ` ${broken.detail ?? 'Check it again later.'}` }
  const n = view?.sources.length ?? 0
  return { lead: 'Nothing new', rest: ` on ${n} source${n === 1 ? '' : 's'}` }
}

const AVATAR_HUES = ['--hue-sky', '--hue-orchid', '--hue-lime', '--hue-azure', '--hue-cyan', '--hue-iris']

// one steady hue per author, from the theme's hues
export function avatarHue(author: string): string {
  let h = 0
  for (const ch of author) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return `var(${AVATAR_HUES[h % AVATAR_HUES.length]})`
}

export const initials = (author: string): string =>
  author.replace(/\[bot\]$/, '').split(/[\s._-]+/).filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase() ?? '').join('') || '?'

// the sessions whose unread count went up between two readings, with the new count
export function risenCounts(before: Record<string, number>, after: Record<string, number>): Array<[string, number]> {
  return Object.entries(after).filter(([key, n]) => n > (before[key] ?? 0))
}
