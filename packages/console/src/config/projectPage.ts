import type { ProjectMaterial, ProjectNote, ProjectPageInput } from '@forge-dev/core'
import { isUrl } from './words.js'

// What a person writes about a project: comparing two versions, joining them, and reading what they paste.

export const LIMIT = { title: 200, goal: 500, decision: 4000, note: 20_000, url: 2048, from: 200 } as const

export const newId = (): string => `x${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`

/* ── Comparing ── */

// the server writes an item's fields in its own order
const flat = (item: object | undefined): string => (item ? JSON.stringify(item, Object.keys(item).sort()) : '')
const sameList = (a: object[], b: object[]) => a.length === b.length && a.every((x, i) => flat(x) === flat(b[i]))

export const samePage = (a: ProjectPageInput, b: ProjectPageInput): boolean =>
  (a.title ?? '') === (b.title ?? '') && a.goal === b.goal && a.brief === b.brief && (a.leftOut ?? '') === (b.leftOut ?? '')
  && sameList(a.decisions, b.decisions) && sameList(a.material, b.material)

/* ── Merging: base is what both started from ── */

interface Change { from: number; to: number; lines: string[] }

// the one stretch of base's lines that next writes differently
function changeOf(base: string[], next: string[]): Change {
  let head = 0
  while (head < base.length && head < next.length && base[head] === next[head]) head++
  let tail = 0
  while (tail < base.length - head && tail < next.length - head && base[base.length - 1 - tail] === next[next.length - 1 - tail]) tail++
  return { from: head, to: base.length - tail, lines: next.slice(head, next.length - tail) }
}

// two texts that cannot be told apart by who is right: the one that holds the other, or both
function bothTexts(theirs: string, mine: string): { text: string; both: boolean } {
  if (mine.includes(theirs)) return { text: mine, both: false }
  if (theirs.includes(mine)) return { text: theirs, both: false }
  return { text: `${theirs}\n${mine}`, both: true }
}

export function mergeText(base: string, mine: string, theirs: string): { text: string; both: boolean } {
  if (mine === theirs || theirs === base) return { text: mine, both: false }
  if (mine === base) return { text: theirs, both: false }
  const lines = base.split('\n')
  const m = changeOf(lines, mine.split('\n'))
  const t = changeOf(lines, theirs.split('\n'))
  const [a, b] = m.from < t.from || (m.from === t.from && m.to <= t.to) ? [m, t] : [t, m]
  const samePlace = a.from === b.from && a.to === b.to
  if (a.to <= b.from && !samePlace) {
    return { text: [...lines.slice(0, a.from), ...a.lines, ...lines.slice(a.to, b.from), ...b.lines, ...lines.slice(b.to)].join('\n'), both: false }
  }
  const from = Math.min(m.from, t.from)
  const to = Math.max(m.to, t.to)
  const version = (c: Change) => [...lines.slice(from, c.from), ...c.lines, ...lines.slice(c.to, to)].join('\n')
  const { text, both } = bothTexts(version(t), version(m))
  return { text: [...lines.slice(0, from), ...(text ? [text] : []), ...lines.slice(to)].join('\n'), both }
}

function mergeList<T extends { id: string }>(base: T[], mine: T[], theirs: T[], id: () => string): { list: T[]; both: boolean } {
  const was = new Map(base.map(x => [x.id, x]))
  const ours = new Map(mine.map(x => [x.id, x]))
  const other = new Set(theirs.map(x => x.id))
  let both = false
  const list: T[] = []
  for (const t of theirs) {
    const m = ours.get(t.id)
    const b = was.get(t.id)
    if (!m) {
      // removed here, unless it was new or rewritten there
      if (flat(b) !== flat(t)) list.push(t)
    } else if (flat(m) === flat(t) || flat(m) === flat(b)) list.push(t)
    else if (flat(t) === flat(b)) list.push(m)
    else {
      both = true
      list.push(t, { ...m, id: id() })
    }
  }
  // new here, or removed there after being rewritten here
  const added = mine.filter(m => !other.has(m.id) && flat(was.get(m.id)) !== flat(m))
  return { list: [...added, ...list], both }
}

export type PagePart = 'name' | 'goal' | 'brief' | 'what it leaves out' | 'decisions' | 'material'
// both: the parts where the two versions disagree and each one is kept
export interface MergedPage { page: ProjectPageInput; both: PagePart[] }

export function mergePages(base: ProjectPageInput, mine: ProjectPageInput, theirs: ProjectPageInput, id: () => string = newId): MergedPage {
  const both: PagePart[] = []
  const notes: ProjectNote[] = []
  // one line holds one version, so the other becomes a note
  const line = (part: PagePart, b: string, m: string, t: string): string => {
    if (m === t || t === b) return m
    if (m === b) return t
    if (t && !m.includes(t)) {
      both.push(part)
      notes.push({ id: id(), kind: 'note', title: `The other ${part}`, note: t, from: 'Written somewhere else' })
    }
    return m || t
  }
  const text = (part: PagePart, b: string, m: string, t: string): string => {
    const out = mergeText(b, m, t)
    if (out.both) both.push(part)
    return out.text
  }
  const title = line('name', base.title ?? '', mine.title ?? '', theirs.title ?? '')
  const goal = line('goal', base.goal, mine.goal, theirs.goal)
  const brief = text('brief', base.brief, mine.brief, theirs.brief)
  const leftOut = text('what it leaves out', base.leftOut ?? '', mine.leftOut ?? '', theirs.leftOut ?? '')
  const decisions = mergeList(base.decisions, mine.decisions, theirs.decisions, id)
  if (decisions.both) both.push('decisions')
  const material = mergeList(base.material, mine.material, theirs.material, id)
  if (material.both) both.push('material')
  return { page: { title, goal, brief, leftOut, decisions: decisions.list, material: [...notes, ...material.list] }, both }
}

export function mergedLine(both: PagePart[]): string {
  if (!both.length) return 'This page was changed somewhere else too. It has both changes now'
  const last = both.at(-1)!
  return `This page was changed somewhere else too. Both versions are kept: ${both.length > 1 ? `${both.slice(0, -1).join(', ')} and ${last}` : last}`
}

/* ── What you write or paste, as material ── */

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text)

function linkOf(text: string): URL | null {
  if (!isUrl(text)) return null
  const url = /^https?:/i.test(text) ? text : `https://${text}`
  return url.length <= LIMIT.url && URL.canParse(url) ? new URL(url) : null
}
export const isLink = (text: string): boolean => linkOf(text.trim()) !== null

export function materialFrom(raw: string, id: () => string = newId): ProjectMaterial | null {
  const text = raw.trim()
  if (!text) return null
  const url = linkOf(text)
  if (url) {
    const host = url.hostname.replace(/^www\./, '')
    const notion = /(^|\.)notion\.(so|com|site)$/.test(host)
    let tail = url.pathname.split('/').filter(Boolean).at(-1) ?? ''
    try { tail = decodeURIComponent(tail) } catch { /* shown as written */ }
    // a Notion address ends in the page's id
    if (notion) tail = tail.replace(/-?[0-9a-f]{32}$/i, '')
    tail = tail.replace(/[-_]+/g, ' ').trim()
    return {
      id: id(), kind: notion ? 'notion' : /(^|\.)figma\.com$/.test(host) ? 'figma' : 'link',
      title: clip(tail ? tail[0].toUpperCase() + tail.slice(1) : host, LIMIT.title), from: clip(host, LIMIT.from), url: url.href,
    }
  }
  const [first, ...rest] = text.split('\n')
  const long = first.length > 60
  return { id: id(), kind: 'note', title: long ? 'Note' : first, note: long ? text : rest.join('\n').trim(), from: 'You' }
}

export const fileTitle = (name: string): string => clip(!name || name === 'image.png' ? 'Pasted image' : name, LIMIT.title)
