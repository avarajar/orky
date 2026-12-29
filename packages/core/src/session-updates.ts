import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname } from 'node:path'
import type { CWSession } from './cw-types.js'
import { isObject } from './claude-connectors.js'
import { createConnectorCaller, type ConnectorCaller, type ToolCallFailure } from './mcp-proxy.js'
import { writePrivateFile } from './private-file.js'
import { cleanNotionMarkup, isNotionUrl, pageFromFetch } from './start-instructions.js'
import { createLimiter, ghFailureReason, runCommand, type Runner } from './task-review.js'

export type UpdateSource = 'linear' | 'notion' | 'github'

export interface SessionUpdate {
  id: string
  source: UpdateSource
  /** the issue id, "PR #12" or "Notion page" */
  where: string
  author: string
  body: string
  at: string
  url: string | null
  /** the quoted text or file an inline comment hangs on */
  context?: string
  /** the lines a review comment points at, the last one being the commented line */
  excerpt?: CodeExcerpt
  /** a comment, or a change to the ticket, page or pull request itself; a status change is only kept as history */
  kind?: 'comment' | 'edit' | 'title' | 'status'
  /** when the source says the comment was last changed */
  editedAt?: string
  own?: boolean
}

export interface CodeExcerpt { path: string; line: number; lines: Array<{ n: number; text: string }> }

export interface StoredUpdate extends Omit<SessionUpdate, 'own' | 'editedAt'> {
  state: 'history' | 'new' | 'seen'
  /** someone changed the comment after it was first read */
  edited?: boolean
}

/** what the ticket, page or pull request itself says, kept to tell when someone changes it */
export interface SourceSnapshot { text: string; title?: string; status?: string }

export type ReviewVerdict = 'approved' | 'changes_requested' | 'review_required'

export interface WatchedSource {
  key: string
  source: UpdateSource
  where: string
  url: string
  ref: string
  /** the issue, page or pull request title, when known */
  title?: string
  /** a pull request's review decision */
  verdict?: ReviewVerdict | null
}

/** a pull request of the session's branch, as the review state knows it */
export interface PullRef { url: string; title?: string; review?: 'APPROVED' | 'CHANGES_REQUESTED' | 'REVIEW_REQUIRED' | null }

export interface SourceStatus extends WatchedSource {
  state: 'ok' | ToolCallFailure['state']
  detail: string | null
  checkedAt: string | null
  failures: number
  baselined: boolean
  snapshot?: SourceSnapshot
}

interface SessionRecord { items: StoredUpdate[]; sources: Record<string, SourceStatus>; touchedAt: string }

type ReadResult = { ok: true; items: SessionUpdate[]; snapshot?: SourceSnapshot | null; title?: string } | ToolCallFailure

const MAX_ITEMS = 300
const MAX_BODY = 4000
const MAX_SNAPSHOT = 64 * 1024
const MAX_DIFF_LINES = 40
const TICK_MS = 30_000
const INTERVAL_MS: Record<UpdateSource, number> = { github: 2 * 60_000, linear: 3 * 60_000, notion: 3 * 60_000 }
// a session without a terminal is read less often, and less again once it has not been opened for a while
const CLOSED_MS = 10 * 60_000
const IDLE_MS = 60 * 60_000
const IDLE_AFTER_MS = 15 * 24 * 60 * 60_000
const BACKOFF_MS = 15 * 60_000
const BACKOFF_AFTER = 3
const IDENTITY_MS = 60 * 60_000
const NO_IDENTITY_MS = 5 * 60_000
const FORGET_MS = 30 * 24 * 60 * 60_000

const str = (v: unknown): string => (typeof v === 'string' ? v : '')

export const linearIssueId = (url: string): string | null =>
  url.match(/linear\.app\/[^/]+\/issue\/([A-Za-z][A-Za-z0-9]*-\d+)/)?.[1]?.toUpperCase() ?? null

export function notionPageId(url: string): string | null {
  if (!isNotionUrl(url)) return null
  const hex = new URL(url).pathname.replace(/-/g, '').match(/([0-9a-f]{32})$/i)?.[1]
  return hex ? hex.toLowerCase() : null
}

export const githubPullRef = (url: string): { repo: string; number: number } | null => {
  const m = url.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/)
  return m ? { repo: m[1], number: Number(m[2]) } : null
}

// the linked ticket or page from the session's start, and every pull request of its branch
export function sourcesFor(session: CWSession, pullRequests: PullRef[]): WatchedSource[] {
  const sources: WatchedSource[] = []
  const link = session.source_url ?? ''
  const issue = session.source === 'linear' ? linearIssueId(link) : null
  if (issue) sources.push({ key: `linear:${issue}`, source: 'linear', where: issue, url: link, ref: issue })
  const page = session.source === 'notion' ? notionPageId(link) : null
  if (page) sources.push({ key: `notion:${page}`, source: 'notion', where: 'Notion page', url: link, ref: page })
  const seen = new Set<string>()
  for (const { url, title, review } of pullRequests) {
    const pr = githubPullRef(url)
    if (!pr || seen.has(url)) continue
    seen.add(url)
    sources.push({
      key: `github:${pr.repo}#${pr.number}`, source: 'github', where: `PR #${pr.number}`, url, ref: `${pr.repo}#${pr.number}`,
      ...(title ? { title } : {}),
      verdict: review ? review.toLowerCase() as ReviewVerdict : null,
    })
  }
  return sources
}

// what a text says, without the parts that change on every read: Linear and Notion sign their file links
// with a fresh query each time
export const stableText = (text: string): string => text.replace(/(https?:\/\/[^\s)\]"'<>?]+)\?[^\s)\]"'<>]*/g, '$1').trim()

const optional = <K extends string, V>(key: K, value: V | undefined): Partial<Record<K, V>> =>
  (value === undefined ? {} : { [key]: value } as Record<K, V>)

const clip = (text: string) => (text.length > MAX_BODY ? `${text.slice(0, MAX_BODY)}…` : text)

export function parseLinearComments(texts: string[], where: string, url: string, me: string | null): SessionUpdate[] {
  for (const text of texts) {
    let body: unknown
    try { body = JSON.parse(text) } catch { continue }
    if (!isObject(body) || !Array.isArray(body.comments)) continue
    return body.comments.flatMap((c): SessionUpdate[] => {
      if (!isObject(c) || typeof c.id !== 'string') return []
      const author = isObject(c.author) ? c.author : {}
      return [{
        id: `linear:${c.id}`, source: 'linear', where, url,
        author: str(author.name) || 'Someone',
        body: clip(str(c.body)),
        at: str(c.createdAt),
        ...(str(c.updatedAt) ? { editedAt: str(c.updatedAt) } : {}),
        ...(str(c.quotedText) ? { context: str(c.quotedText) } : {}),
        ...(me && author.id === me ? { own: true } : {}),
      }]
    })
  }
  throw new Error('Linear answered an unknown shape')
}

const decode = (s: string) => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, '\'').replace(/&amp;/g, '&')

const attrs = (tag: string): Record<string, string> =>
  Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map(m => [m[1], decode(m[2])]))

// notion-get-comments answers discussions as XML, inside a JSON envelope's text or bare
export function parseNotionComments(texts: string[], url: string): SessionUpdate[] {
  const xml = texts.map((t) => {
    try {
      const body = JSON.parse(t) as unknown
      return isObject(body) && typeof body.text === 'string' ? body.text : ''
    } catch {
      return t
    }
  }).find(t => t.includes('<discussions'))
  if (xml === undefined) throw new Error('Notion answered an unknown shape')
  const items: SessionUpdate[] = []
  for (const d of xml.matchAll(/<discussion\b([^>]*)>([\s\S]*?)<\/discussion>/g)) {
    const discussion = attrs(d[1])
    for (const c of d[2].matchAll(/<comment\b([^>]*)>([\s\S]*?)<\/comment>/g)) {
      const a = attrs(c[1])
      if (!a.id) continue
      const email = a['user-url']?.split('/').pop() ?? ''
      items.push({
        id: `notion:${a.id}`, source: 'notion', where: 'Notion page',
        url: a.url || url,
        author: email || 'Someone',
        body: clip(decode(c[2].replace(/<[^>]+>/g, '')).trim()),
        at: a.datetime ?? '',
        ...(discussion['text-context'] ? { context: discussion['text-context'] } : {}),
        ...(a['by-you'] === 'true' ? { own: true } : {}),
      })
    }
  }
  return items
}

// GitHub's diff_hunk ends on the commented line; keep the last few lines of the side it was written on
export function excerptOf(hunk: string, path: string, line: number | null, keep = 3): CodeExcerpt | undefined {
  if (!hunk || !path || !line) return undefined
  const rows = hunk.split('\n').slice(1).filter(l => !l.startsWith('-') && !l.startsWith('\\'))
  const last = rows.slice(-keep)
  if (!last.length) return undefined
  return { path, line, lines: last.map((l, i) => ({ n: line - (last.length - 1 - i), text: l.slice(1) })) }
}

const REVIEW_WORDS: Record<string, string> = { APPROVED: 'Approved', CHANGES_REQUESTED: 'Requested changes', DISMISSED: 'Review dismissed' }

// gh api --jq prints one JSON object per line
export function parseGithubLines(stdout: string, kind: 'issue' | 'review-comment' | 'review', where: string, me: string | null): SessionUpdate[] {
  return stdout.split('\n').flatMap((line): SessionUpdate[] => {
    if (!line.trim()) return []
    let row: unknown
    try { row = JSON.parse(line) } catch { return [] }
    if (!isObject(row) || (typeof row.id !== 'number' && typeof row.id !== 'string')) return []
    let body = str(row.body).trim()
    if (kind === 'review') {
      if (!body && !REVIEW_WORDS[str(row.state)]) return []
      body = body || REVIEW_WORDS[str(row.state)]
    }
    const author = str(row.user) || 'Someone'
    return [{
      id: `github:${kind}:${row.id}`, source: 'github', where,
      author, body: clip(body), at: str(row.at), url: str(row.url) || null,
      ...(str(row.edited) ? { editedAt: str(row.edited) } : {}),
      ...(str(row.path) ? { context: str(row.path) } : {}),
      ...(kind === 'review-comment' && str(row.side) !== 'LEFT' ? optional('excerpt', excerptOf(str(row.hunk), str(row.path), typeof row.line === 'number' ? row.line : null)) : {}),
      ...(me && author === me ? { own: true } : {}),
    }]
  })
}

// adds what a read found: everything on a source's first read is history, later ones are new unless the person wrote them;
// answers the new ones
export function mergeRead(record: SessionRecord, sourceKey: string, found: SessionUpdate[]): StoredUpdate[] {
  const status = record.sources[sourceKey]
  const known = new Map(record.items.map(i => [i.id, i]))
  const added: StoredUpdate[] = []
  for (const { own, editedAt, ...item } of found) {
    const before = known.get(item.id)
    if (before) {
      // the same comment with other words: someone edited it; the person's own edits only update the text
      if (stableText(before.body) === stableText(item.body)) continue
      before.body = item.body
      if (own) continue
      Object.assign(before, { state: 'new', edited: true, at: editedAt || before.at })
      added.push(before)
      continue
    }
    const state = !status?.baselined ? 'history' : own ? 'seen' : 'new'
    const stored: StoredUpdate = { ...item, state }
    known.set(item.id, stored)
    record.items.push(stored)
    if (state === 'new') added.push(stored)
  }
  if (status) status.baselined = true
  if (record.items.length > MAX_ITEMS) {
    record.items.sort((a, b) => a.at.localeCompare(b.at))
    record.items.splice(0, record.items.length - MAX_ITEMS)
  }
  return added
}

// a short line diff: the lines that went and came, common lines left out, at most MAX_DIFF_LINES
export function lineDiff(before: string, after: string, max = MAX_DIFF_LINES): string {
  const a = before.split('\n'), b = after.split('\n')
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let endA = a.length, endB = b.length
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB-- }
  const x = a.slice(start, endA), y = b.slice(start, endB)
  const out: string[] = []
  if (x.length * y.length > 4_000_000) {
    out.push(...x.map(l => `- ${l}`), ...y.map(l => `+ ${l}`))
  } else {
    // longest common subsequence over what differs
    const dp = Array.from({ length: x.length + 1 }, () => new Uint32Array(y.length + 1))
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
    let i = 0, j = 0
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) { i++; j++ }
      // a removed line comes before the line that replaced it
      else if (i < x.length && (j === y.length || dp[i + 1][j] >= dp[i][j + 1])) out.push(`- ${x[i++]}`)
      else out.push(`+ ${y[j++]}`)
    }
  }
  const shown = out.filter(l => l.trim() !== '+' && l.trim() !== '-')
  return shown.length > max ? [...shown.slice(0, max), `… ${shown.length - max} more changed lines`].join('\n') : shown.join('\n')
}

const hash = (text: string): string => {
  let h = 5381
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0
  return h.toString(36)
}

const WHAT_CHANGED: Record<UpdateSource, string> = { linear: 'Description', notion: 'Page', github: 'Description' }

// what changed on the ticket, page or pull request itself since the last read, as updates; the first read only keeps a copy
export function snapshotChanges(source: WatchedSource, before: SourceSnapshot | undefined, after: SourceSnapshot, at: string): SessionUpdate[] {
  if (!before) return []
  const items: SessionUpdate[] = []
  for (const kind of ['status', 'title'] as const) {
    const was = before[kind], is = after[kind]
    if (!was || !is || was === is) continue
    items.push({
      id: `${source.key}:${kind}:${hash(is)}:${at}`, source: source.source, where: source.where, url: source.url, kind,
      author: kind === 'status' ? 'Status' : 'Title', body: `${was} → ${is}`, at,
      // a moved ticket is nothing to read, so it is stored as seen
      ...(kind === 'status' ? { own: true } : {}),
    })
  }
  if (stableText(before.text) !== stableText(after.text)) {
    const diff = lineDiff(stableText(before.text), stableText(after.text))
    if (diff) items.push({
      id: `${source.key}:edit:${hash(after.text)}`, source: source.source, where: source.where, url: source.url, kind: 'edit',
      author: WHAT_CHANGED[source.source], body: diff, at,
    })
  }
  return items
}

// no escape or control characters reach a terminal from someone else's text
// get_issue's title, description and status
export function issueFields(texts: string[]): { title: string | null; snapshot: SourceSnapshot } | null {
  for (const text of texts) {
    try {
      const body = JSON.parse(text) as unknown
      if (!isObject(body) || typeof body.title !== 'string') continue
      const state = isObject(body.status) ? str(body.status.name) : str(body.status)
      const title = body.title.trim()
      return { title: title || null, snapshot: { text: str(body.description).slice(0, MAX_SNAPSHOT), ...(title ? { title } : {}), ...(state ? { status: state } : {}) } }
    } catch { /* not this one */ }
  }
  return null
}

export const terminalSafe = (text: string): string => text.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '')

export function pasteText(u: StoredUpdate): string {
  const source = u.source === 'linear' ? 'Linear' : u.source === 'notion' ? 'Notion' : 'GitHub'
  const when = u.at ? ` (${u.at.slice(0, 16).replace('T', ' ')})` : ''
  const head = u.kind === 'status' || u.kind === 'title' ? `The ${u.kind} of ${source} ${u.where} changed${when}:`
    : u.kind === 'edit' ? `The ${u.source === 'notion' ? 'page' : 'description'} of ${source} ${u.where} changed${when} (lines removed with -, added with +):`
    : `${u.author} ${u.edited ? 'edited a comment' : 'commented'} on ${source} ${u.where}${when}:`
  const lines = [head]
  if (u.context) lines.push(`On: ${u.context}`)
  lines.push(u.body)
  if (u.url) lines.push(u.url)
  return terminalSafe(lines.join('\n'))
}

/** a session whose terminal is closed, still watched while CW keeps it active */
export interface ClosedSession { key: string; lastOpened: string | null }

export interface SessionUpdatesDeps {
  file: string
  liveKeys: () => string[]
  /** active sessions without a terminal; read every 10 min, hourly once unopened for 15 days */
  closedSessions?: () => ClosedSession[]
  /** comments that just became new, after the source's first read */
  onNew?: (key: string, items: StoredUpdate[]) => void
  getSession: (project: string, sessionDir: string) => CWSession | null
  configDir: (account: string) => string
  paste: (project: string, sessionDir: string, text: string) => boolean
  pullRequests: (project: string, sessionDir: string, session: CWSession) => Promise<PullRef[]>
  callTool?: ConnectorCaller
  run?: Runner
  now?: () => number
}

export interface UpdatesView { sources: SourceStatus[]; items: StoredUpdate[] }

/** Watches live sessions' tickets, pages and pull requests for comments the person has not seen */
export class SessionUpdates {
  private records: Record<string, SessionRecord> = {}
  private nextAt = new Map<string, number>()
  private running = new Map<string, Promise<void>>()
  private identities = new Map<string, { until: number; value: string | null }>()
  private prs = new Map<string, { until: number; refs: PullRef[] }>()
  private timer: ReturnType<typeof setInterval> | null = null
  private limit = createLimiter(4)
  private callTool: ConnectorCaller
  private run: Runner
  private now: () => number

  constructor(private deps: SessionUpdatesDeps) {
    this.callTool = deps.callTool ?? createConnectorCaller()
    this.run = deps.run ?? runCommand
    this.now = deps.now ?? Date.now
    this.load()
  }

  start(): void {
    if (this.timer) return
    this.timer = setInterval(() => { void this.tick() }, TICK_MS)
    this.timer.unref?.()
    void this.tick()
  }

  dispose(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  counts(): Record<string, number> {
    return Object.fromEntries(Object.entries(this.records)
      .map(([key, r]) => [key, r.items.filter(i => i.state === 'new').length] as const)
      .filter(([, n]) => n > 0))
  }

  /** each session's ticket status, as last read */
  statuses(): Record<string, string> {
    return Object.fromEntries(Object.entries(this.records).flatMap(([key, r]) => {
      const status = Object.values(r.sources).find(s => s.snapshot?.status)?.snapshot?.status
      return status ? [[key, status] as const] : []
    }))
  }

  view(project: string, sessionDir: string): UpdatesView {
    const record = this.records[`${project}::${sessionDir}`]
    if (!record) return { sources: [], items: [] }
    return { sources: Object.values(record.sources), items: [...record.items].sort((a, b) => b.at.localeCompare(a.at)) }
  }

  markSeen(project: string, sessionDir: string, ids: string[] | 'all'): number {
    const record = this.records[`${project}::${sessionDir}`]
    if (!record) return 0
    let changed = 0
    for (const item of record.items) {
      if (item.state === 'new' && (ids === 'all' || ids.includes(item.id))) { item.state = 'seen'; changed++ }
    }
    if (changed) this.save()
    return changed
  }

  send(project: string, sessionDir: string, id: string): 'sent' | 'unknown' | 'no_terminal' {
    const item = this.records[`${project}::${sessionDir}`]?.items.find(i => i.id === id)
    if (!item) return 'unknown'
    if (!this.deps.paste(project, sessionDir, pasteText(item))) return 'no_terminal'
    this.markSeen(project, sessionDir, [id])
    return 'sent'
  }

  /** Reads every source of one session now, whatever its clock says */
  check(project: string, sessionDir: string): Promise<void> {
    return this.once(project, sessionDir, true)
  }

  async tick(): Promise<void> {
    const live = new Set(this.deps.liveKeys())
    const paced = new Map<string, number | null>([...live].map(key => [key, null]))
    for (const { key, lastOpened } of this.deps.closedSessions?.() ?? []) {
      if (live.has(key)) continue
      const opened = lastOpened ? Date.parse(lastOpened) : NaN
      paced.set(key, Number.isFinite(opened) && this.now() - opened < IDLE_AFTER_MS ? CLOSED_MS : IDLE_MS)
    }
    await Promise.all([...paced].map(([key, every]) => {
      const at = key.indexOf('::')
      return at < 0 ? undefined : this.once(key.slice(0, at), key.slice(at + 2), false, every)
    }))
  }

  // every: how often a closed session is read; null for a live one, read at each source's own pace
  private once(project: string, sessionDir: string, force: boolean, every: number | null = null): Promise<void> {
    const key = `${project}::${sessionDir}`
    const running = this.running.get(key)
    if (running) return running
    const next = this.checkSession(project, sessionDir, force, every).finally(() => this.running.delete(key))
    this.running.set(key, next)
    return next
  }

  // the branch's pull requests, looked up no more often than GitHub is read
  private async pullRequestsOf(key: string, project: string, sessionDir: string, session: CWSession, force: boolean, every: number): Promise<PullRef[]> {
    const hit = this.prs.get(key)
    if (hit && !force && hit.until > this.now()) return hit.refs
    const refs = await this.deps.pullRequests(project, sessionDir, session).catch(() => hit?.refs ?? [])
    this.prs.set(key, { until: this.now() + every, refs })
    return refs
  }

  private async checkSession(project: string, sessionDir: string, force: boolean, every: number | null): Promise<void> {
    const key = `${project}::${sessionDir}`
    // a closed session's pull requests are looked up at its own pace, before asking git and gh
    if (!force && every !== null && (this.nextAt.get(`${key}|`) ?? 0) > this.now()) return
    const session = this.deps.getSession(project, sessionDir)
    if (!session) return
    if (every !== null) this.nextAt.set(`${key}|`, this.now() + every)
    const sources = sourcesFor(session, await this.pullRequestsOf(key, project, sessionDir, session, force, every ?? INTERVAL_MS.github))
    if (!sources.length) return
    const record = this.records[key] ??= { items: [], sources: {}, touchedAt: new Date(this.now()).toISOString() }
    const due = sources.filter(s => force || (this.nextAt.get(`${key}|${s.key}`) ?? 0) <= this.now())
    if (!due.length) return
    let changed = false
    const fresh: StoredUpdate[] = []
    await Promise.all(due.map(source => this.limit(async () => {
      const status = record.sources[source.key] ??= { ...source, state: 'ok', detail: null, checkedAt: null, failures: 0, baselined: false }
      const known = `${status.title}|${status.verdict}`
      if (source.title) status.title = source.title
      if (source.verdict !== undefined) status.verdict = source.verdict
      if (known !== `${status.title}|${status.verdict}`) changed = true
      const result = await this.read(session, source, status).catch((err: unknown): ReadResult => ({ ok: false, state: 'error', detail: err instanceof Error ? err.message : String(err) }))
      status.checkedAt = new Date(this.now()).toISOString()
      const before = `${status.state}|${status.detail}|${status.baselined}|${record.items.length}`
      if (result.ok) {
        Object.assign(status, { state: 'ok', detail: null, failures: 0 })
        if (result.title) status.title = result.title
        if (result.snapshot) {
          const at = new Date(this.now()).toISOString()
          const changes = status.baselined ? snapshotChanges(source, status.snapshot, result.snapshot, at) : []
          if (JSON.stringify(status.snapshot) !== JSON.stringify(result.snapshot)) { status.snapshot = result.snapshot; changed = true }
          result.items.push(...changes)
        }
        fresh.push(...mergeRead(record, source.key, result.items))
      } else {
        Object.assign(status, { state: result.state, detail: result.detail, failures: status.failures + 1 })
      }
      if (before !== `${status.state}|${status.detail}|${status.baselined}|${record.items.length}`) changed = true
      const wait = status.failures >= BACKOFF_AFTER ? Math.max(BACKOFF_MS, every ?? 0) : every ?? INTERVAL_MS[source.source]
      this.nextAt.set(`${key}|${source.key}`, this.now() + wait)
    })))
    record.touchedAt = new Date(this.now()).toISOString()
    if (changed) this.save()
    if (fresh.length) this.deps.onNew?.(key, fresh)
  }

  private async read(session: CWSession, source: WatchedSource, status: SourceStatus): Promise<ReadResult> {
    if (source.source === 'github') return this.readGithub(source)
    if (!session.account) return { ok: false, state: 'not_connected', detail: 'This session has no account' }
    const configDir = this.deps.configDir(session.account)
    if (source.source === 'linear') {
      const answer = await this.callTool(configDir, 'Linear', 'list_comments', { issueId: source.ref, limit: 100, orderBy: 'createdAt' })
      if (!answer.ok) return answer
      const me = await this.identity(`linear:${configDir}`, async () => {
        const who = await this.callTool(configDir, 'Linear', 'whoami', {})
        if (!who.ok) return null
        const body = JSON.parse(who.texts[0] ?? '{}') as { user?: { id?: unknown } }
        return typeof body.user?.id === 'string' ? body.user.id : null
      })
      // the issue itself, to tell when its description or status changes; a failed read keeps the last copy
      const issue = await this.callTool(configDir, 'Linear', 'get_issue', { id: source.ref })
      const fields = issue.ok ? issueFields(issue.texts) : null
      return { ok: true, items: parseLinearComments(answer.texts, source.where, source.url, me), snapshot: fields?.snapshot ?? null, ...(fields?.title ? { title: fields.title } : {}) }
    }
    const answer = await this.callTool(configDir, 'Notion', 'notion-get-comments', { page_id: source.ref })
    if (!answer.ok) return answer
    const page = await this.callTool(configDir, 'Notion', 'notion-fetch', { id: source.ref })
    const fetched = page.ok && page.texts[0] ? pageFromFetch(page.texts[0]) : null
    return {
      ok: true, items: parseNotionComments(answer.texts, source.url),
      snapshot: fetched ? { text: cleanNotionMarkup(fetched.text).slice(0, MAX_SNAPSHOT) } : null,
      ...(fetched?.title ? { title: fetched.title } : {}),
    }
  }

  private async readGithub(source: WatchedSource): Promise<ReadResult> {
    const [repo, number] = source.ref.split('#')
    const me = await this.identity('github', async () => {
      const r = await this.run('gh', ['api', 'user', '--jq', '.login'], homedir())
      return r.code === 0 ? r.stdout.trim() || null : null
    })
    const base = `repos/${repo}`
    const reads: Array<[kind: 'issue' | 'review-comment' | 'review', path: string, jq: string]> = [
      ['issue', `${base}/issues/${number}/comments`, '.[] | {id, user: .user.login, body, at: .created_at, edited: .updated_at, url: .html_url}'],
      ['review-comment', `${base}/pulls/${number}/comments`, '.[] | {id, user: .user.login, body, at: .created_at, edited: .updated_at, url: .html_url, path, line, side, hunk: .diff_hunk}'],
      ['review', `${base}/pulls/${number}/reviews`, '.[] | {id, user: .user.login, body, state, at: .submitted_at, url: .html_url}'],
    ]
    const [results, pull] = await Promise.all([
      Promise.all(reads.map(([, path, jq]) => this.run('gh', ['api', '--paginate', `${path}?per_page=100`, '--jq', jq], homedir()))),
      // the pull request's own description, to tell when it changes
      this.run('gh', ['api', `${base}/pulls/${number}`, '--jq', '.body // ""'], homedir()),
    ])
    const failed = results.find(r => r.code !== 0)
    if (failed) return { ok: false, state: 'error', detail: ghFailureReason(failed) }
    const snapshot = pull.code === 0 ? { text: pull.stdout.replace(/\r\n?/g, '\n').trimEnd().slice(0, MAX_SNAPSHOT) } : null
    return { ok: true, items: results.flatMap((r, i) => parseGithubLines(r.stdout, reads[i][0], source.where, me)), snapshot }
  }

  private async identity(key: string, read: () => Promise<string | null>): Promise<string | null> {
    const hit = this.identities.get(key)
    if (hit && hit.until > this.now()) return hit.value
    const value = await read().catch(() => null)
    // an unknown identity is asked again sooner than a known one
    this.identities.set(key, { until: this.now() + (value ? IDENTITY_MS : NO_IDENTITY_MS), value })
    return value
  }

  private load(): void {
    if (!existsSync(this.deps.file)) return
    try {
      const raw = JSON.parse(readFileSync(this.deps.file, 'utf-8')) as unknown
      if (!isObject(raw)) return
      const cutoff = this.now() - FORGET_MS
      for (const [key, value] of Object.entries(raw)) {
        if (!isObject(value) || !Array.isArray(value.items) || !isObject(value.sources)) continue
        const touched = Date.parse(str(value.touchedAt))
        if (Number.isFinite(touched) && touched < cutoff) continue
        const record = value as unknown as SessionRecord
        // earlier versions counted status changes as unread
        for (const item of record.items) if (item.kind === 'status' && item.state === 'new') item.state = 'seen'
        this.records[key] = record
      }
    } catch {
      // a broken file starts over; every source takes a new baseline
    }
  }

  private save(): void {
    mkdirSync(dirname(this.deps.file), { recursive: true })
    writePrivateFile(this.deps.file, JSON.stringify(this.records))
  }
}
