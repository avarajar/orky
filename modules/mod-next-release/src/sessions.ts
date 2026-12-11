import type { SessionInfo } from '@forge-dev/sdk'

export interface IssueSession { sessionDir: string; done: boolean }

// the CW session of an issue: task-<ID> as the start card names it, else an older task-<id>-<title> one; an active one wins
export function sessionFor(id: string, project: string, sessions: SessionInfo[]): IssueSession | undefined {
  const exact = `task-${id}`.toLowerCase()
  const rank = (s: SessionInfo) => {
    const dir = s.sessionDir.toLowerCase()
    const named = dir === exact || s.task?.toLowerCase() === id.toLowerCase()
    if (!named && !dir.startsWith(`${exact}-`)) return -1
    return (s.status === 'done' ? 0 : 2) + (named ? 1 : 0)
  }
  let best: SessionInfo | undefined
  let bestRank = -1
  for (const s of sessions) {
    if (s.project !== project || s.type !== 'task') continue
    const r = rank(s)
    if (r > bestRank) [best, bestRank] = [s, r]
  }
  return best && { sessionDir: best.sessionDir, done: best.status === 'done' }
}

// a Notion page link or bare id as a link
export function notionUrl(tracker: string): string | null {
  if (!tracker) return null
  if (/^https?:\/\//.test(tracker)) return tracker
  const id = tracker.replace(/-/g, '')
  return /^[0-9a-f]{32}$/i.test(id) ? `https://www.notion.so/${id}` : null
}
