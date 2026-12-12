import type { Issue, Places, ReleaseReading } from './reader'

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

export type Lane = 'yours' | 'waiting' | 'done'

// who an issue waits on: you, someone reviewing or testing it, or nobody
export const laneOf = (i: Status): Lane => (isClosed(i) ? 'done' : isWaiting(i) ? 'waiting' : 'yours')

export function byLane(issues: Issue[]): Record<Lane, Issue[]> {
  const lanes: Record<Lane, Issue[]> = { yours: [], waiting: [], done: [] }
  for (const i of sortByState(issues)) lanes[laneOf(i)].push(i)
  return lanes
}

const DAY = 86_400_000

// whole days until a target, null once it has passed
export function daysUntil(target: Date, now = new Date()): number | null {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const days = Math.round((target.getTime() - today.getTime()) / DAY)
  return days < 0 ? null : days
}

export function countdown(target: Date, now = new Date()): string | null {
  const days = daysUntil(target, now)
  return days === null ? null : days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`
}

export function ago(iso: string, now = Date.now()): string {
  const min = Math.round((now - new Date(iso).getTime()) / 60_000)
  if (!Number.isFinite(min)) return ''
  if (min < 1) return 'just now'
  if (min < 60) return `${min} min ago`
  const h = Math.round(min / 60)
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`
}

// the three places that should name an issue of a release
export const PLACES = [
  { key: 'release', name: 'Linear release', short: 'the Linear release', where: (r: Pick<ReleaseReading, 'version' | 'label'>) => `the Linear release ${r.version}` },
  { key: 'label', name: 'Label', short: 'the label', where: (r: Pick<ReleaseReading, 'version' | 'label'>) => `the ${r.label ?? 'release'} label` },
  { key: 'tracker', name: 'Notion', short: 'Notion', where: (r: Pick<ReleaseReading, 'version' | 'label'>) => `the ${r.version} section of the Notion tracker` },
] as const

const list = (names: string[], joint: 'and' | 'or') => (names.length > 1 ? `${names.slice(0, -1).join(', ')} ${joint} ${names.at(-1)}` : names[0])

// one line on whether the places agree: all of them, only one, or which ones lack it
export function verdict(places: Places | undefined): { text: string; ok: boolean } | null {
  const known = PLACES.filter(p => places?.[p.key] !== undefined)
  if (!known.length) return null
  const here = known.filter(p => places![p.key])
  const away = known.filter(p => !places![p.key])
  if (!away.length) return { text: known.length === PLACES.length ? 'In all three' : `In ${list(here.map(p => p.short), 'and')}`, ok: true }
  if (here.length === 1) return { text: `Only in ${here[0].short}`, ok: false }
  return { text: `Not in ${list(away.map(p => p.short), 'or')}`, ok: false }
}
