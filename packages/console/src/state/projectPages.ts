import { signal } from '@preact/signals'
import type { ProjectDecision, ProjectImageUpload, ProjectMaterial, ProjectPage, ProjectPageConflict, ProjectPageInput } from '@forge-dev/core'
import { showToast } from '@forge-dev/ui'
import { errorText, readJson, requestJson } from '../config/api.js'
import { fileTitle, LIMIT, materialFrom, mergedLine, mergePages, newId, samePage } from '../config/projectPage.js'
import { pageTitles } from './live.js'
import { kept } from './storage.js'

// The page each project has: what you write is saved after a pause, over what the server last had.

export interface PageEntry {
  // what the server last had
  saved: ProjectPage
  // the same with what you wrote since
  page: ProjectPageInput
  // why the last save failed, empty when it did not
  problem: string
}
type Written = Pick<PageEntry, 'saved' | 'page'>

export const pages = signal<Record<string, PageEntry>>({})
// why a page could not be read
export const unread = signal<Record<string, string>>({})
// images on their way up, per project
export const uploading = signal<Record<string, number>>({})

const PAUSE_MS = 900
const RETRY_MS = 15_000
// a little longer than a toast with Undo stays
const UNDO_MS = 10_000
// a browser takes up to 64 KiB from a page that is closing
const LEAVING_CHARS = 20_000

const url = (project: string) => `/api/cw/project-pages/${encodeURIComponent(project)}`
export const imageUrl = (project: string, image: string): string => `${url(project)}/images/${encodeURIComponent(image)}`

export const isDirty = (e: Written): boolean => !samePage(e.saved, e.page)
const put = (project: string, change: PageEntry) => {
  pages.value = { ...pages.value, [project]: change }
  const title = change.page.title ?? ''
  if ((pageTitles.value[project] ?? '') === title) return
  pageTitles.value = { ...pageTitles.value, [project]: title }
  kept.set('page-titles', pageTitles.value)
}
// a page is read only once opened, so its name is remembered for the sidebar
pageTitles.value = { ...kept.get<Record<string, string>>('page-titles', {}), ...pageTitles.value }

/* ── What could not be saved before the window closed ── */

const spareKey = (project: string) => `unsaved-page.${project}`
const keepSpare = (project: string, e: Written) => kept.set(spareKey(project), { saved: e.saved, page: e.page })
const dropSpare = (project: string) => { if (kept.get(spareKey(project), null)) kept.set(spareKey(project), null) }

/* ── Reading ── */

function take(project: string, theirs: ProjectPage, refused = false): void {
  const now = pages.value[project]
  // a slow answer, older than what is here; a refused save is never that
  if (now && theirs.rev < now.saved.rev && !refused) return
  const mine: Written | null = now ?? kept.get<Written | null>(spareKey(project), null)
  if (!now) dropSpare(project)
  if (!mine || !isDirty(mine) || samePage(mine.page, theirs)) return put(project, { saved: theirs, page: theirs, problem: '' })
  if (theirs.rev === mine.saved.rev) put(project, { saved: theirs, page: mine.page, problem: now?.problem ?? '' })
  else {
    const { page, both } = mergePages(mine.saved, mine.page, theirs)
    put(project, { saved: theirs, page, problem: '' })
    showToast(mergedLine(both), 'info')
  }
  plan(project)
}

export async function loadPage(project: string): Promise<void> {
  try {
    take(project, await requestJson<ProjectPage>('GET', url(project)))
    if (unread.value[project]) unread.value = { ...unread.value, [project]: '' }
  } catch (err) {
    // one already here goes on, and its next save says what is wrong
    if (!pages.value[project]) unread.value = { ...unread.value, [project]: errorText(err) }
  }
}

/* ── Saving ── */

const timers = new Map<string, ReturnType<typeof setTimeout>>()
const saving = new Set<string>()

function plan(project: string, ms = PAUSE_MS): void {
  clearTimeout(timers.get(project))
  timers.set(project, setTimeout(() => { void savePage(project) }, ms))
}

export async function savePage(project: string): Promise<void> {
  clearTimeout(timers.get(project))
  const sent = pages.value[project]
  if (!sent || saving.has(project) || !isDirty(sent)) return
  saving.add(project)
  let failed = false
  let merged = false
  try {
    const body = JSON.stringify({ ...sent.page, rev: sent.saved.rev })
    const res = await fetch(url(project), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body, keepalive: body.length < LEAVING_CHARS })
    const conflict = res.status === 409 ? await res.json() as ProjectPageConflict : null
    if (conflict) {
      take(project, conflict.page, true)
      merged = true
    } else {
      const saved = await readJson<ProjectPage>(res)
      const now = pages.value[project]
      if (now && saved.rev >= now.saved.rev) put(project, { saved, page: samePage(now.page, sent.page) ? saved : now.page, problem: '' })
      dropSpare(project)
    }
  } catch (err) {
    failed = true
    const now = pages.value[project]
    if (now) {
      const problem = err instanceof TypeError ? 'Orky does not answer' : errorText(err)
      if (now.problem !== problem) showToast(`This page is not saved: ${problem}`, 'error')
      put(project, { ...now, problem })
      keepSpare(project, now)
      if (err instanceof TypeError) plan(project, RETRY_MS)
    }
  } finally {
    saving.delete(project)
  }
  const now = pages.value[project]
  if (!failed && now && isDirty(now)) plan(project, merged ? 0 : PAUSE_MS)
}

export function editPage(project: string, change: Partial<ProjectPageInput>): void {
  const now = pages.value[project]
  if (!now) return
  put(project, { ...now, page: { ...now.page, ...change } })
  plan(project)
}

/* ── Decisions and material ── */

type ListName = 'decisions' | 'material'
type ItemOf<K extends ListName> = ProjectPageInput[K][number]

const listOf = <K extends ListName>(project: string, name: K): Array<ItemOf<K>> => (pages.value[project]?.page[name] ?? []) as Array<ItemOf<K>>
const setList = <K extends ListName>(project: string, name: K, list: Array<ItemOf<K>>) => editPage(project, { [name]: list })

function remove<K extends ListName>(project: string, name: K, item: ItemOf<K>, said: string): void {
  const list = listOf(project, name)
  const i = list.findIndex(x => x.id === item.id)
  if (i < 0) return
  setList(project, name, list.filter(x => x.id !== item.id))
  showToast(said, 'info', {
    label: 'Undo',
    run: () => {
      const now = listOf(project, name)
      if (!now.some(x => x.id === item.id)) setList(project, name, [...now.slice(0, i), item, ...now.slice(i)])
    },
  })
}

// false when the project's page could not be read, so nothing was kept
export async function addDecision(project: string, decision: Pick<ProjectDecision, 'text'> & Partial<Pick<ProjectDecision, 'from' | 'sessionDir'>>): Promise<boolean> {
  if (!pages.value[project]) await loadPage(project)
  if (!pages.value[project]) return false
  const made: ProjectDecision = {
    id: newId(), text: decision.text.trim().slice(0, LIMIT.decision), at: Date.now(), from: (decision.from ?? '').slice(0, LIMIT.from),
    ...(decision.sessionDir ? { sessionDir: decision.sessionDir } : {}),
  }
  setList(project, 'decisions', [made, ...listOf(project, 'decisions')])
  return true
}
export const removeDecision = (project: string, d: ProjectDecision): void => remove(project, 'decisions', d, 'Decision removed')

const addMaterial = (project: string, item: ProjectMaterial) => setList(project, 'material', [item, ...listOf(project, 'material')])
export const renameMaterial = (project: string, id: string, title: string): void =>
  setList(project, 'material', listOf(project, 'material').map(m => (m.id === id ? { ...m, title } : m)))

// false keeps what was typed where it was typed
export function addText(project: string, text: string): boolean {
  if (text.trim().length > LIMIT.note) {
    showToast('A note takes up to 20,000 characters. Put longer text in the brief', 'error')
    return false
  }
  const item = materialFrom(text)
  if (!item || !pages.value[project]) return false
  addMaterial(project, item)
  return true
}

const count = (project: string, by: 1 | -1) => { uploading.value = { ...uploading.value, [project]: (uploading.value[project] ?? 0) + by } }

async function addImage(project: string, file: File, from: string): Promise<void> {
  count(project, 1)
  try {
    const { id } = await readJson<ProjectImageUpload>(await fetch(`${url(project)}/images`, { method: 'POST', headers: { 'Content-Type': file.type }, body: file }))
    addMaterial(project, { id: newId(), kind: 'image', title: fileTitle(file.name), from, image: id })
  } catch (err) {
    showToast(`${fileTitle(file.name)} was not added: ${err instanceof TypeError ? 'Orky does not answer' : errorText(err)}`, 'error')
  } finally {
    count(project, -1)
  }
}

export function addFiles(project: string, files: Iterable<File>, from: 'Pasted' | 'Dropped' | 'Chosen'): void {
  if (!pages.value[project]) return
  for (const file of files) {
    if (file.type.startsWith('image/')) void addImage(project, file, from)
    else addMaterial(project, { id: newId(), kind: 'file', title: fileTitle(file.name), from })
  }
}

/* ── An image's file goes once nothing can bring the image back ── */

const doomed = new Map<string, { project: string; image: string; timer: ReturnType<typeof setTimeout> }>()
const shows = (page: ProjectPageInput, image: string) => page.material.some(m => m.kind === 'image' && m.image === image)

function dropImage(project: string, image: string, leaving = false): void {
  const key = `${project}/${image}`
  clearTimeout(doomed.get(key)?.timer)
  doomed.delete(key)
  const now = pages.value[project]
  if (!now || shows(now.page, image)) return
  // the saved page still shows it, so its file waits for the next save
  if (shows(now.saved, image)) { if (!leaving) doom(project, image) }
  else void fetch(imageUrl(project, image), { method: 'DELETE', keepalive: true }).catch(() => {})
}

function doom(project: string, image: string): void {
  const key = `${project}/${image}`
  clearTimeout(doomed.get(key)?.timer)
  doomed.set(key, { project, image, timer: setTimeout(() => dropImage(project, image), UNDO_MS) })
}

export function removeMaterial(project: string, m: ProjectMaterial): void {
  remove(project, 'material', m, `${m.title || 'Note'} removed`)
  if (m.kind === 'image') doom(project, m.image)
}

/* ── Leaving ── */

// the project is gone, and its page with it
export function forgetPage(project: string): void {
  clearTimeout(timers.get(project))
  const { [project]: _gone, ...rest } = pages.value
  pages.value = rest
  const { [project]: _title, ...titles } = pageTitles.value
  pageTitles.value = titles
  kept.set('page-titles', titles)
  dropSpare(project)
}

const saveAll = () => { for (const project of Object.keys(pages.value)) void savePage(project) }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveAll() })
addEventListener('online', saveAll)
addEventListener('pagehide', () => {
  for (const [project, e] of Object.entries(pages.value)) if (isDirty(e)) keepSpare(project, e)
  saveAll()
  for (const { project, image } of [...doomed.values()]) dropImage(project, image, true)
})
