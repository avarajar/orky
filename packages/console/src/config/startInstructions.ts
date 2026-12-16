// Start instructions: what every cw work session of an account or project starts with (server: start-instructions.ts)

export type ScopeKind = 'account' | 'project'
export interface StartLink { url: string; title?: string; snapshot?: string; readAt?: string; error?: string }
export interface StartConfig { text: string; links: StartLink[] }
export interface LegacyFile { name: string; text: string }
export interface ScopeView {
  scope: { kind: ScopeKind; name: string }
  config: StartConfig | null
  inherits: { account: string; config: StartConfig | null } | null
  legacy: LegacyFile[]
  file: string
  composed: string
}
export interface Candidate { url: string; title?: string; snapshot: string; previous: string | null; readAt: string }

export const scopeUrl = (kind: ScopeKind, name: string) => `/api/cw/start-instructions/${kind}/${encodeURIComponent(name)}`

const NOTION_HOSTS = new Set(['notion.so', 'www.notion.so', 'notion.com', 'www.notion.com', 'app.notion.com'])

export function isNotionUrl(url: string): boolean {
  try {
    const u = new URL(url.trim())
    return u.protocol === 'https:' && (NOTION_HOSTS.has(u.hostname) || u.hostname.endsWith('.notion.site'))
  } catch {
    return false
  }
}

// about four characters a token, the usual rough count for English and Spanish prose
export const approxTokens = (text: string) => Math.ceil(text.length / 4)

export function tokenLine(text: string): string {
  if (!text.trim()) return 'Sessions get nothing extra at start.'
  const t = approxTokens(text)
  return `Every new session gets about ${t < 1000 ? t : `${(t / 1000).toFixed(1)}k`} tokens of this.`
}

// past this, a page pasted into every session crowds its context
export const HEAVY_TOKENS = 4000

export function heavyLine(text: string): string | null {
  const t = approxTokens(text)
  if (t <= HEAVY_TOKENS) return null
  return `That is heavy for every session: about ${(t / 1000).toFixed(1)}k tokens before it starts. Put the rules a session needs in the text and leave long pages out.`
}

export function readAgo(iso: string | undefined, now: number): string {
  if (!iso) return 'not read yet'
  const ms = now - Date.parse(iso)
  if (!Number.isFinite(ms)) return 'not read yet'
  const min = Math.floor(ms / 60_000)
  if (min < 1) return 'read just now'
  if (min < 60) return `read ${min} min ago`
  const h = Math.floor(min / 60)
  if (h < 24) return `read ${h} h ago`
  const d = Math.floor(h / 24)
  return `read ${d} day${d === 1 ? '' : 's'} ago`
}

// what the user would start from when a project gets its own: the account's text and links, without snapshots
export const startFrom = (c: StartConfig | null): StartConfig => ({ text: c?.text ?? '', links: (c?.links ?? []).map(l => ({ url: l.url, ...(l.title ? { title: l.title } : {}) })) })

// the text area's first value: the saved text, else an account's work_init.md that is about to be imported
export const initialText = (v: ScopeView): string => v.config?.text ?? v.legacy.find(l => l.name === 'work_init.md')?.text ?? ''

export const sameLinks = (a: StartLink[], b: StartLink[]) => a.length === b.length && a.every((l, i) => l.url === b[i].url && (l.title ?? '') === (b[i].title ?? ''))

export interface DiffLine { kind: 'same' | 'add' | 'del'; text: string }

// a line diff (longest common subsequence); pages longer than the limit compare as all removed then all added
export function lineDiff(before: string, after: string, limit = 3000): DiffLine[] {
  const a = before ? before.split('\n') : []
  const b = after ? after.split('\n') : []
  if (a.length > limit || b.length > limit) return [...a.map(text => ({ kind: 'del' as const, text })), ...b.map(text => ({ kind: 'add' as const, text }))]
  const m = a.length
  const n = b.length
  const lcs: Uint16Array[] = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1))
  for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--) lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1])
  const out: DiffLine[] = []
  let i = 0
  let j = 0
  while (i < m && j < n) {
    if (a[i] === b[j]) { out.push({ kind: 'same', text: a[i] }); i++; j++ }
    else if (lcs[i + 1][j] >= lcs[i][j + 1]) out.push({ kind: 'del', text: a[i++] })
    else out.push({ kind: 'add', text: b[j++] })
  }
  while (i < m) out.push({ kind: 'del', text: a[i++] })
  while (j < n) out.push({ kind: 'add', text: b[j++] })
  return out
}

// only the changed lines and two around each, the rest folded into a count
export function changedOnly(lines: DiffLine[], context = 2): Array<DiffLine | { kind: 'gap'; count: number }> {
  const keep = lines.map(() => false)
  lines.forEach((l, i) => {
    if (l.kind === 'same') return
    for (let k = Math.max(0, i - context); k <= Math.min(lines.length - 1, i + context); k++) keep[k] = true
  })
  const out: Array<DiffLine | { kind: 'gap'; count: number }> = []
  let gap = 0
  lines.forEach((l, i) => {
    if (keep[i]) {
      if (gap) out.push({ kind: 'gap', count: gap })
      gap = 0
      out.push(l)
    } else gap++
  })
  if (gap) out.push({ kind: 'gap', count: gap })
  return out
}
