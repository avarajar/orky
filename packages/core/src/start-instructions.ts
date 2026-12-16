import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { AgentRunInput, AgentRunResult } from '@forge-dev/sdk'
import { ACCOUNT_NAME_RE } from './cw-types.js'

// What every cw work session of an account or project starts with: text plus Notion pages kept as snapshots.
// Orky edits it here; CW reads the composed file (a project's START.md replaces its account's templates/start.md).

export const NOTION_FETCH = 'mcp__claude_ai_Notion__notion-fetch'
export const MAX_TEXT = 64 * 1024
export const MAX_LINKS = 16
export const MAX_SNAPSHOT = 256 * 1024
const LEGACY = ['work_init.md', 'work_resume.md'] as const

export type ScopeKind = 'account' | 'project'
export interface Scope { kind: ScopeKind; name: string }
export interface StartLink { url: string; title?: string; snapshot?: string; readAt?: string; error?: string }
export interface StartConfig { text: string; links: StartLink[] }
export interface Candidate { url: string; title?: string; snapshot: string; previous: string | null; readAt: string }
export interface LegacyFile { name: string; text: string }
export interface ScopeView {
  scope: Scope
  config: StartConfig | null
  // a project without its own: the account it inherits from and that account's config
  inherits: { account: string; config: StartConfig | null } | null
  // an account's work_init.md and work_resume.md that CW still reads
  legacy: LegacyFile[]
  file: string
  composed: string
}

type Store = Record<string, StartConfig>

const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v)
const key = (s: Scope) => `${s.kind}:${s.name}`

export function parseScope(kind: string, name: string): Scope | null {
  if ((kind !== 'account' && kind !== 'project') || !ACCOUNT_NAME_RE.test(name)) return null
  return { kind, name }
}

// a Notion page link: notion.so, notion.com (app.notion.com is what Notion shares now) or a workspace's notion.site
const NOTION_HOSTS = new Set(['notion.so', 'www.notion.so', 'notion.com', 'www.notion.com', 'app.notion.com'])

export function isNotionUrl(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && (NOTION_HOSTS.has(u.hostname) || u.hostname.endsWith('.notion.site'))
  } catch {
    return false
  }
}

// text and links from a request; snapshots are never taken from it
export function checkConfig(value: unknown): { text: string; links: Array<{ url: string; title?: string }> } | null {
  if (!isRecord(value)) return null
  const text = typeof value.text === 'string' ? value.text : ''
  if (text.length > MAX_TEXT || !Array.isArray(value.links) || value.links.length > MAX_LINKS) return null
  const links: Array<{ url: string; title?: string }> = []
  for (const raw of value.links) {
    if (!isRecord(raw) || typeof raw.url !== 'string') return null
    const url = raw.url.trim()
    if (!isNotionUrl(url) || links.some(l => l.url === url)) return null
    const title = typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim().slice(0, 200) : undefined
    links.push({ url, ...(title ? { title } : {}) })
  }
  return { text, links }
}

// notion-fetch's markup that only weighs on a session's context: comment threads around text, mentions, callouts,
// the table of contents and paragraph tags go, their words stay; code blocks are left as they are
export function cleanNotionMarkup(page: string): string {
  return page.split(/(^```[^\n]*\n[\s\S]*?^```[ \t]*$)/m).map((part, i) => i % 2 === 1 ? part : part
    .replace(/<span discussion-urls="[^"]*">([\s\S]*?)<\/span>/g, '$1')
    .replace(/<mention[^>]*>([\s\S]*?)<\/mention>/g, '$1')
    .replace(/<mention[^>]*\/>/g, '')
    .replace(/<date start="([^"]*)"[^>]*\/>/g, '$1')
    .replace(/<\/?callout[^>]*>/g, '')
    .replace(/<table-of-contents[^>]*\/?>/g, '')
    .replace(/<\/?p(\s[^>]*)?>/g, '')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')).join('')
}

// what CW pastes: the text, then each page read, under its title, link and date
export function compose(config: StartConfig | null): string {
  if (!config) return ''
  const parts: string[] = []
  if (config.text.trim()) parts.push(config.text.trim())
  for (const link of config.links) {
    if (!link.snapshot) continue
    const day = link.readAt ? link.readAt.slice(0, 10) : ''
    parts.push(`## ${link.title || 'Notion page'}\n(${link.url}${day ? `, read ${day}` : ''})\n\n${cleanNotionMarkup(link.snapshot).trim()}`)
  }
  return parts.join('\n\n')
}

// the page from notion-fetch's raw result: Notion's JSON with the page in text, its content block when there is one
export function pageFromFetch(raw: string): { title?: string; text: string } {
  let text = raw
  let title: string | undefined
  try {
    const json = JSON.parse(raw) as { text?: unknown; title?: unknown }
    if (typeof json.text === 'string') text = json.text
    if (typeof json.title === 'string' && json.title.trim()) title = json.title.trim()
  } catch {
    // not JSON: the page as is
  }
  const content = /<content>([\s\S]*?)<\/content>/.exec(text)?.[1]
  return { ...(title ? { title } : {}), text: (content ?? text).trim() }
}

export interface StartInstructionsOptions {
  file: string
  cwHome: string
  projectAccount: (project: string) => string | null
  run: (input: AgentRunInput) => Promise<AgentRunResult>
  now?: () => Date
}

export class StartInstructions {
  private pending = new Map<string, Candidate>()

  constructor(private o: StartInstructionsOptions) {}

  private now() { return (this.o.now ?? (() => new Date()))() }

  private read(): Store {
    try {
      const raw = JSON.parse(readFileSync(this.o.file, 'utf-8')) as unknown
      return isRecord(raw) ? raw as Store : {}
    } catch {
      return {}
    }
  }

  private write(store: Store) {
    mkdirSync(dirname(this.o.file), { recursive: true })
    writeFileSync(this.o.file, JSON.stringify(store, null, 2))
  }

  // where CW reads a scope's instructions
  fileFor(s: Scope): string {
    return s.kind === 'account'
      ? join(this.o.cwHome, 'accounts', s.name, 'templates', 'start.md')
      : join(this.o.cwHome, 'sessions', s.name, 'START.md')
  }

  private legacyFor(s: Scope): LegacyFile[] {
    if (s.kind !== 'account') return []
    const dir = join(this.o.cwHome, 'accounts', s.name, 'templates')
    return LEGACY.flatMap(name => {
      const p = join(dir, name)
      try {
        return existsSync(p) ? [{ name, text: readFileSync(p, 'utf-8') }] : []
      } catch {
        return []
      }
    })
  }

  view(s: Scope): ScopeView {
    const store = this.read()
    const config = store[key(s)] ?? null
    let inherits: ScopeView['inherits'] = null
    if (s.kind === 'project' && !config) {
      const account = this.o.projectAccount(s.name)
      if (account) inherits = { account, config: store[key({ kind: 'account', name: account })] ?? null }
    }
    return { scope: s, config, inherits, legacy: this.legacyFor(s), file: this.fileFor(s), composed: compose(config ?? inherits?.config ?? null) }
  }

  // keeps the snapshots of links still listed; importLegacy moves the account's work_init.md and work_resume.md to a backup
  save(s: Scope, input: { text: string; links: Array<{ url: string; title?: string }> }, importLegacy = false): ScopeView {
    const store = this.read()
    const before = store[key(s)]
    const links = input.links.map(l => {
      const kept = before?.links.find(b => b.url === l.url)
      return { ...(kept ?? {}), url: l.url, ...(l.title ? { title: l.title } : kept?.title ? { title: kept.title } : {}) }
    })
    const config: StartConfig = { text: input.text, links }
    if (!config.text.trim() && !links.length) delete store[key(s)]
    else store[key(s)] = config
    this.write(store)
    for (const url of [...this.pending.keys()]) if (url.startsWith(`${key(s)} `) && !links.some(l => `${key(s)} ${l.url}` === url)) this.pending.delete(url)
    if (importLegacy) this.backupLegacy(s)
    this.writeComposed(s, store[key(s)] ?? null)
    return this.view(s)
  }

  private backupLegacy(s: Scope) {
    if (s.kind !== 'account') return
    const dir = join(this.o.cwHome, 'accounts', s.name, 'templates')
    const stamp = this.now().toISOString().replace(/[:.]/g, '-')
    for (const name of LEGACY) {
      const p = join(dir, name)
      if (!existsSync(p)) continue
      const backup = join(dir, 'backup')
      mkdirSync(backup, { recursive: true })
      renameSync(p, join(backup, `${name}.${stamp}`))
    }
  }

  private writeComposed(s: Scope, config: StartConfig | null) {
    const file = this.fileFor(s)
    const text = compose(config)
    if (!text) {
      rmSync(file, { force: true })
      return
    }
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, `${text}\n`)
  }

  private accountFor(s: Scope): string {
    if (s.kind === 'account') return s.name
    const account = this.o.projectAccount(s.name)
    if (!account) throw new StartError('bad_request', `project ${s.name} has no account`)
    return account
  }

  // reads one listed link again; nothing is kept until keep()
  async refresh(s: Scope, url: string): Promise<Candidate> {
    const config = this.read()[key(s)]
    const link = config?.links.find(l => l.url === url)
    if (!link) throw new StartError('not_found', 'that link is not in these instructions')
    if (!isNotionUrl(url)) throw new StartError('bad_request', 'only Notion pages can be read')
    const account = this.accountFor(s)
    let result: AgentRunResult
    try {
      result = await this.o.run({
        account,
        prompt: `Call ${NOTION_FETCH} with id "${url}". Its result reaches the reader on its own: do not read it, copy it or summarize it. If the call fails, answer with one line saying why.`,
        allowedTools: [NOTION_FETCH],
        keepToolResults: [NOTION_FETCH],
        timeoutMs: 3 * 60_000,
      })
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e)
      this.markError(s, url, message)
      throw new StartError('upstream', message)
    }
    const raw = result.toolResults?.find(r => r.tool === NOTION_FETCH)?.text
    if (!raw) {
      const why = result.text.trim().split('\n')[0]?.slice(0, 300) || 'the Notion connector gave nothing back'
      const message = `Could not read the page under ${account}: ${why}`
      this.markError(s, url, message)
      throw new StartError('upstream', message)
    }
    const page = pageFromFetch(raw)
    if (!page.text) throw new StartError('upstream', 'the page came back empty')
    if (page.text.length > MAX_SNAPSHOT) throw new StartError('bad_request', `the page is ${Math.round(page.text.length / 1024)} KB; keep it under ${MAX_SNAPSHOT / 1024} KB, since every session gets it`)
    const candidate: Candidate = { url, ...(page.title ? { title: page.title } : {}), snapshot: page.text, previous: link.snapshot ?? null, readAt: this.now().toISOString() }
    this.pending.set(`${key(s)} ${url}`, candidate)
    return candidate
  }

  private markError(s: Scope, url: string, error: string) {
    const store = this.read()
    const link = store[key(s)]?.links.find(l => l.url === url)
    if (!link) return
    link.error = error.slice(0, 300)
    this.write(store)
  }

  // keeps the last candidate read for this link
  keep(s: Scope, url: string): ScopeView {
    const candidate = this.pending.get(`${key(s)} ${url}`)
    if (!candidate) throw new StartError('conflict', 'nothing read to keep; refresh first')
    const store = this.read()
    const config = store[key(s)]
    const link = config?.links.find(l => l.url === url)
    if (!config || !link) throw new StartError('not_found', 'that link is not in these instructions')
    link.snapshot = candidate.snapshot
    link.readAt = candidate.readAt
    if (!link.title && candidate.title) link.title = candidate.title
    delete link.error
    this.write(store)
    this.pending.delete(`${key(s)} ${url}`)
    this.writeComposed(s, config)
    return this.view(s)
  }

  discard(s: Scope, url: string) {
    this.pending.delete(`${key(s)} ${url}`)
  }
}

export class StartError extends Error {
  constructor(public code: 'bad_request' | 'not_found' | 'conflict' | 'upstream', message: string) {
    super(message)
  }
}
