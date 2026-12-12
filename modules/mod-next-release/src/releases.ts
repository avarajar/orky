export interface LinearRelease { id: string; name: string; version: string; url?: string; slugId?: string; issueCount?: number; stage?: string; stageType?: string }
export interface TrackerEntry { version: string; target?: string; shipped: boolean }
export interface Upcoming { version: string; linear?: LinearRelease; target?: string; due?: string }

type V = [number, number, number]

function parseVersion(text: string | undefined): V | null {
  const m = /(\d+)\.(\d+)(?:\.(\d+))?/.exec(text ?? '')
  return m ? [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)] : null
}

export function compareVersions(a: string, b: string): number {
  const x = parseVersion(a) ?? [0, 0, 0]
  const y = parseVersion(b) ?? [0, 0, 0]
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
}

// one spelling per version, so "v1.6" from one source meets "1.6.0" from the other
export const versionKey = (text: string) => parseVersion(text)?.join('.') ?? text

const clean = (s: string) => s.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim()

// the tracker's release headers as Notion search highlights them: "✅ 1.6.1 (target - 12/9/26) --- 1.6.2 (target - 12/22/26)"
export function parseTracker(highlight: string | null | undefined): TrackerEntry[] {
  if (!highlight) return []
  const seen = new Set<string>()
  return highlight.split(/\s*---\s*/).flatMap(part => {
    const text = clean(part)
    const m = /^(✅\s*)?(?:release\s+)?v?(\d+\.\d+(?:\.\d+)?)\b(.*)$/i.exec(text)
    if (!m) return []
    const version = versionKey(m[2])
    if (seen.has(version)) return []
    seen.add(version)
    const target = /target[^\d]*(\d{1,2}\/\d{1,2}\/\d{2,4})/i.exec(m[3])?.[1]
    return [{ version, shipped: Boolean(m[1]), target }]
  })
}

const HEADER = /^(✅\s*)?(?:release\s+)?v?(\d+\.\d+(?:\.\d+)?)\b(.*\btarget\b.*)$/i
const ISSUE_LINK = /linear\.app\/[^/\s"'<>]+\/issue\/([A-Za-z][A-Za-z0-9]*-\d+)/g

const plain = (line: string) => line.replace(/<[^>]*>/g, '').replace(/&nbsp;|\u00a0/g, ' ').replace(/\s+/g, ' ').trim()

export interface TrackerPage { entries: TrackerEntry[]; sections: Record<string, string[]> }

// the whole tracker page as Notion's fetch gives it: one header per release ("1.6.2 (target - 12/22/26)", ✅ once shipped),
// and under each, up to the next header, links to the Linear issues it carries
export function parseTrackerPage(text: string): TrackerPage {
  const entries: TrackerEntry[] = []
  const sections: Record<string, Set<string>> = {}
  let current: Set<string> | null = null
  for (const line of text.split('\n')) {
    const m = HEADER.exec(plain(line))
    if (m) {
      const version = versionKey(m[2])
      if (!entries.some(e => e.version === version)) {
        const target = /target[^\d]*(\d{1,2}\/\d{1,2}\/\d{2,4})/i.exec(m[3])?.[1]
        entries.push({ version, shipped: Boolean(m[1]), target })
      }
      current = sections[version] ??= new Set()
      continue
    }
    if (current) for (const [, id] of line.matchAll(ISSUE_LINK)) current.add(id.toUpperCase())
  }
  return { entries, sections: Object.fromEntries(Object.entries(sections).map(([v, ids]) => [v, [...ids]])) }
}

const OPEN = new Set(['planned', 'started'])

// the releases still to ship, oldest first: Linear's open releases and the tracker's unshipped headers above the last shipped one
export function upcoming(releases: LinearRelease[], tracker: TrackerEntry[]): Upcoming[] {
  const shipped = [
    ...tracker.filter(t => t.shipped).map(t => t.version),
    ...releases.filter(r => r.stageType === 'completed').map(r => r.version),
  ].filter(v => parseVersion(v)).sort(compareVersions)
  const last = shipped.at(-1)
  const open = releases.filter(r => OPEN.has(r.stageType ?? '') && parseVersion(r.version))
  const byVersion = new Map<string, Upcoming>()
  for (const r of open) byVersion.set(versionKey(r.version), { version: versionKey(r.version), linear: r })
  for (const t of tracker.filter(t => !t.shipped)) byVersion.set(t.version, { ...byVersion.get(t.version), version: t.version, target: t.target })
  const all = withDue([...byVersion.values()].sort((a, b) => compareVersions(a.version, b.version)))
  if (last) return all.filter(u => compareVersions(u.version, last) > 0)
  // without anything shipped to go by, old releases nobody closed would come first, so only the newest counts
  return all.slice(-1)
}

const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

const HALF_YEAR = 182 * 86_400_000

// a target months before the previous release's is the old year typed in January, so it moves a year on
function withDue(list: Upcoming[]): Upcoming[] {
  let previous: Date | null = null
  return list.map(u => {
    let d = targetDate(u.target)
    if (!d) return u
    if (previous && previous.getTime() - d.getTime() > HALF_YEAR) d = new Date(d.getFullYear() + 1, d.getMonth(), d.getDate())
    previous = d
    return { ...u, due: day(d) }
  })
}

// a tracker date (M/D/YY) as a local day, when it reads as one
export function targetDate(target: string | undefined): Date | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(target ?? '')
  if (!m) return null
  const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])
  const d = new Date(year, Number(m[1]) - 1, Number(m[2]))
  return d.getMonth() === Number(m[1]) - 1 ? d : null
}
