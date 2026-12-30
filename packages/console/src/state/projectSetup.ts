import { signal } from '@preact/signals'
import { showToast } from '@forge-dev/ui'
import { postJson, requestJson } from '../config/api.js'
import { cleanBranch, projectSettingsUrl, type ProjectBase } from '../config/branches.js'
import { approxTokens, initialText, isNotionUrl, sameLinks, scopeUrl, startFrom, type Candidate, type ScopeKind, type ScopeView, type StartLink } from '../config/startInstructions.js'
import { act } from './actions.js'

// What a new task of a project starts with: its base branch and its start instructions.

export const bases = signal<Record<string, ProjectBase>>({})
export async function loadBase(project: string): Promise<void> {
  const base = await requestJson<ProjectBase>('GET', projectSettingsUrl(project)).catch(() => null)
  if (base) bases.value = { ...bases.value, [project]: base }
}
export const baseOf = (project: string): string | null => bases.value[project]?.baseBranch ?? bases.value[project]?.repoDefault ?? null

// an empty branch goes back to the repository's default
export async function saveBase(project: string, branch: string): Promise<boolean> {
  const saved = await act(`base ${project}`, () => requestJson<ProjectBase>('PUT', projectSettingsUrl(project), { baseBranch: cleanBranch(branch) || null }))
  if (!saved) return false
  bases.value = { ...bases.value, [project]: saved }
  showToast(saved.baseBranch ? `New tasks start from ${saved.baseBranch}` : 'New tasks start from the repository’s default', 'success')
  return true
}

/* ── Start instructions, with what you wrote and did not save ── */

export interface InstructionsDraft {
  view: ScopeView
  text: string
  links: StartLink[]
  // false while a project uses its account's
  own: boolean
  // a page's address still being typed
  url: string
  // pages just read, waiting for your yes
  read: Record<string, Candidate>
}

export const instructions = signal<Record<string, InstructionsDraft>>({})
export const scopeKey = (kind: ScopeKind, name: string): string => `${kind}/${name}`
export const isImporting = (v: ScopeView): boolean => v.scope.kind === 'account' && !v.config && v.legacy.length > 0
export const isUnsaved = (d: InstructionsDraft): boolean =>
  d.text !== initialText(d.view) || !sameLinks(d.links, d.view.config?.links ?? []) || isImporting(d.view)

export function editInstructions(key: string, change: Partial<InstructionsDraft>): void {
  const now = instructions.value[key]
  if (now) instructions.value = { ...instructions.value, [key]: { ...now, ...change } }
}

const freshDraft = (view: ScopeView, was?: InstructionsDraft): InstructionsDraft => ({
  view, text: initialText(view), links: view.config?.links ?? [], own: view.config !== null || !view.inherits, url: was?.url ?? '', read: was?.read ?? {},
})
// what the server knows about each page, on the list as you have it
const withReads = (links: StartLink[], view: ScopeView) => links.map(l => view.config?.links.find(s => s.url === l.url) ?? l)

function put(key: string, draft: InstructionsDraft): void {
  instructions.value = { ...instructions.value, [key]: draft }
}

export async function loadInstructions(kind: ScopeKind, name: string): Promise<void> {
  const view = await requestJson<ScopeView>('GET', scopeUrl(kind, name))
  const key = scopeKey(kind, name)
  const now = instructions.value[key]
  const unsaved = now && (isUnsaved(now) || (now.own && !now.view.config && now.view.inherits))
  put(key, unsaved ? { ...now, view, links: withReads(now.links, view) } : freshDraft(view, now))
}

export async function saveInstructions(kind: ScopeKind, name: string, text: string, links: StartLink[], said: string): Promise<void> {
  const key = scopeKey(kind, name)
  const now = instructions.value[key]
  if (!now) return
  const body = { text, links: links.map(l => ({ url: l.url, ...(l.title ? { title: l.title } : {}) })), importLegacy: kind === 'account' && now.view.legacy.length > 0 }
  const view = await act(`save ${key}`, () => requestJson<ScopeView>('PUT', scopeUrl(kind, name), body), said)
  if (!view) return
  const later = instructions.value[key]
  // what you typed while it saved stays
  put(key, later && later.text !== now.text ? { ...later, view, links: withReads(later.links, view) } : freshDraft(view, later))
}

// a project that stops using its account's starts from a copy of them
export function giveOwn(key: string): void {
  const now = instructions.value[key]
  if (now) editInstructions(key, { own: true, ...startFrom(now.view.inherits?.config ?? null) })
}
export function useAccounts(key: string): void {
  const now = instructions.value[key]
  if (now) put(key, freshDraft(now.view, now))
}

export function addLink(key: string): void {
  const now = instructions.value[key]
  const url = now?.url.trim()
  if (!now) return
  if (!url || !isNotionUrl(url)) return showToast('Paste the link of a Notion page', 'error')
  if (now.links.some(l => l.url === url)) return showToast('That page is already here')
  editInstructions(key, { links: [...now.links, { url }], url: '' })
}

export async function readLink(kind: ScopeKind, name: string, url: string): Promise<void> {
  const key = scopeKey(kind, name)
  const found = await act(`read ${key} ${url}`, () => postJson<Candidate>(`${scopeUrl(kind, name)}/refresh`, { url }))
  const now = instructions.value[key]
  if (found && now) editInstructions(key, { read: { ...now.read, [url]: found } })
  // the server keeps why it failed beside the page
  if (!found) await loadInstructions(kind, name).catch(() => {})
}

export async function settleLink(kind: ScopeKind, name: string, url: string, discard: boolean): Promise<void> {
  const key = scopeKey(kind, name)
  const view = await act(`keep ${key} ${url}`, () => postJson<ScopeView>(`${scopeUrl(kind, name)}/keep`, { url, ...(discard ? { discard: true } : {}) }), discard ? undefined : 'New tasks get this version')
  const now = instructions.value[key]
  if (!view || !now) return
  const { [url]: _settled, ...read } = now.read
  put(key, { ...now, view, read, links: withReads(now.links, view) })
}

export const tokenWords = (text: string): string => {
  const n = approxTokens(text)
  return n < 1000 ? `${n} tokens` : `${(n / 1000).toFixed(1)}k tokens`
}

// one line on what a new task reads first
export function instructionsLine(view: ScopeView): string {
  if ((view.config ?? view.inherits?.config)?.links.some(l => !l.snapshot)) return 'A Notion page was never read'
  if (!view.composed.trim()) return 'None yet'
  return `${view.config ? 'Its own' : `From ${view.inherits?.account ?? 'its account'}`}, ${tokenWords(view.composed)}`
}
