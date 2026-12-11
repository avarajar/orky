import type { Issue } from './reader'

type Status = Pick<Issue, 'status' | 'statusType'>

// Linear's state types, in the order the page lists them
const ORDER = ['started', 'unstarted', 'triage', 'backlog', 'completed', 'canceled']
const TONE: Record<string, string> = { started: '--blue', unstarted: '--ink-2', triage: '--orange', backlog: '--ink-3', completed: '--green', canceled: '--ink-4' }

export const isClosed = (i: Status) => i.statusType === 'completed' || i.statusType === 'canceled'

// a started issue in review, QA, staging or a deploy is out of your hands
export const isWaiting = (i: Status) => i.statusType === 'started' && /review|\bqa\b|\buat\b|staging|deploy/i.test(i.status)

export const toneOf = (i: Status) => (isWaiting(i) ? '--purple' : TONE[i.statusType] ?? '--ink-3')

const rank = (type: string) => (ORDER.includes(type) ? ORDER.indexOf(type) : ORDER.length)

export const sortByState = (issues: Issue[]) => [...issues].sort((a, b) => rank(a.statusType) - rank(b.statusType))

export function summary(issues: Issue[]): string {
  if (!issues.length) return 'Nothing assigned to you'
  const started = issues.filter(i => i.statusType === 'started')
  const waiting = started.filter(isWaiting).length
  const parts = [`${issues.length} ${issues.length === 1 ? 'issue' : 'issues'} yours`, `${issues.filter(isClosed).length} done`]
  if (started.length > waiting) parts.push(`${started.length - waiting} in progress`)
  if (waiting) parts.push(`${waiting} in review or QA`)
  return parts.join(' · ')
}

const DAY = 86_400_000

// days until a target, for a target still ahead
export function countdown(target: Date, now = new Date()): string | null {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const days = Math.round((target.getTime() - today.getTime()) / DAY)
  if (days < 0) return null
  return days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`
}

export function ago(iso: string, now = Date.now()): string {
  const min = Math.round((now - new Date(iso).getTime()) / 60_000)
  if (!Number.isFinite(min)) return ''
  if (min < 1) return 'just now'
  if (min < 60) return `${min} min ago`
  const h = Math.round(min / 60)
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`
}
