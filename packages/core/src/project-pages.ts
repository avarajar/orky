import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { writePrivateFile } from './private-file.js'

// What a person writes about a project, one file each in <dataDir>/project-pages, with its images beside it

export interface ProjectDecision {
  id: string
  text: string
  // when it was made, in milliseconds
  at: number
  // where it came from, as shown: a session's title, or empty when written by hand
  from: string
  // the session of this project it was kept from
  sessionDir?: string
}

interface MaterialBase {
  id: string
  title: string
  // where it came from, as shown: a site, "You", "Pasted"
  from: string
}
export interface ProjectNote extends MaterialBase { kind: 'note'; note: string }
export interface ProjectLink extends MaterialBase { kind: 'link' | 'notion' | 'figma'; url: string }
// image is the id an upload answered; title is its caption
export interface ProjectImage extends MaterialBase { kind: 'image'; image: string }
// a file is only named, never stored
export interface ProjectFile extends MaterialBase { kind: 'file' }
export type ProjectMaterial = ProjectNote | ProjectLink | ProjectImage | ProjectFile

export interface ProjectPageInput {
  title?: string
  goal: string
  brief: string
  // what the brief leaves out, for now
  leftOut?: string
  // newest first, as the page shows them
  decisions: ProjectDecision[]
  material: ProjectMaterial[]
}
// rev is 0 until the page is first saved
export interface ProjectPage extends ProjectPageInput { rev: number }
export interface ProjectPageConflict { error: string; page: ProjectPage }
export interface ProjectImageUpload { id: string }

export const MAX_PAGE_BYTES = 2 * 1024 * 1024
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024
const MAX_IMAGES = 500
const MAX_ITEMS = 500
const MAX = { title: 200, goal: 500, brief: 50_000, leftOut: 10_000, decision: 4000, note: 20_000, from: 200, url: 2048, sessionDir: 300 } as const

const ITEM_ID_RE = /^[A-Za-z0-9_-]{1,64}$/
const IMAGE_ID_RE = /^[a-f0-9]{32}\.(png|jpg|webp|gif)$/
const IMAGE_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }

type Checked<T> = { ok: true; value: T } | { ok: false; error: string }
type Fields = Record<string, unknown>

class Wrong extends Error {}

function fields(value: unknown, where: string): Fields {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Wrong(`${where} must be an object`)
  return value as Fields
}

function text(value: unknown, max: number, where: string): string {
  if (typeof value !== 'string') throw new Wrong(`${where} must be text`)
  if (value.length > max) throw new Wrong(`${where} takes up to ${max} characters`)
  return value
}

function itemId(value: unknown, where: string): string {
  if (typeof value !== 'string' || !ITEM_ID_RE.test(value)) throw new Wrong(`${where}.id must be 1 to 64 letters, numbers, - or _`)
  return value
}

function items<T extends { id: string }>(value: unknown, where: string, read: (item: Fields, where: string) => T): T[] {
  if (!Array.isArray(value)) throw new Wrong(`${where} must be a list`)
  if (value.length > MAX_ITEMS) throw new Wrong(`${where} takes up to ${MAX_ITEMS} items`)
  const list = value.map((item, i) => read(fields(item, `${where}[${i}]`), `${where}[${i}]`))
  if (new Set(list.map(i => i.id)).size !== list.length) throw new Wrong(`${where} has a repeated id`)
  return list
}

function decision(d: Fields, where: string): ProjectDecision {
  if (typeof d.at !== 'number' || !Number.isFinite(d.at) || d.at < 0) throw new Wrong(`${where}.at must be a time in milliseconds`)
  return {
    id: itemId(d.id, where),
    text: text(d.text, MAX.decision, `${where}.text`),
    at: d.at,
    from: text(d.from, MAX.from, `${where}.from`),
    ...(d.sessionDir === undefined ? {} : { sessionDir: text(d.sessionDir, MAX.sessionDir, `${where}.sessionDir`) }),
  }
}

// the page renders it as a link, so nothing but a web address passes
function webUrl(value: unknown, where: string): string {
  const url = text(value, MAX.url, where)
  if (!/^https?:\/\//i.test(url) || !URL.canParse(url)) throw new Wrong(`${where} must be an http or https address`)
  return url
}

function materialItem(m: Fields, where: string): ProjectMaterial {
  const base = { id: itemId(m.id, where), title: text(m.title, MAX.title, `${where}.title`), from: text(m.from, MAX.from, `${where}.from`) }
  switch (m.kind) {
    case 'note': return { ...base, kind: m.kind, note: text(m.note, MAX.note, `${where}.note`) }
    case 'link':
    case 'notion':
    case 'figma': return { ...base, kind: m.kind, url: webUrl(m.url, `${where}.url`) }
    case 'image':
      if (typeof m.image !== 'string' || !IMAGE_ID_RE.test(m.image)) throw new Wrong(`${where}.image must be an uploaded image's id`)
      return { ...base, kind: m.kind, image: m.image }
    case 'file': return { ...base, kind: m.kind }
    default: throw new Wrong(`${where}.kind must be note, link, notion, figma, image or file`)
  }
}

export function checkProjectPage(value: unknown): Checked<ProjectPage> {
  try {
    const p = fields(value, 'The page')
    if (typeof p.rev !== 'number' || !Number.isSafeInteger(p.rev) || p.rev < 0) throw new Wrong('rev must be the number the page was read with')
    const page: ProjectPage = {
      rev: p.rev,
      ...(p.title === undefined ? {} : { title: text(p.title, MAX.title, 'title') }),
      goal: text(p.goal, MAX.goal, 'goal'),
      brief: text(p.brief, MAX.brief, 'brief'),
      ...(p.leftOut === undefined ? {} : { leftOut: text(p.leftOut, MAX.leftOut, 'leftOut') }),
      decisions: items(p.decisions, 'decisions', decision),
      material: items(p.material, 'material', materialItem),
    }
    if (Buffer.byteLength(JSON.stringify(page)) > MAX_PAGE_BYTES) throw new Wrong('The page takes up to 2 MB')
    return { ok: true, value: page }
  } catch (err) {
    if (err instanceof Wrong) return { ok: false, error: err.message }
    throw err
  }
}

// what the bytes are, whatever the upload says; an SVG can carry script, so it is never one of them
export function imageKind(bytes: Uint8Array): string | null {
  const head = Buffer.from(bytes.subarray(0, 12)).toString('latin1')
  if (head.startsWith('\x89PNG\r\n\x1a\n')) return 'png'
  if (head.startsWith('\xff\xd8\xff')) return 'jpg'
  if (head.startsWith('GIF87a') || head.startsWith('GIF89a')) return 'gif'
  if (head.startsWith('RIFF') && head.slice(8) === 'WEBP') return 'webp'
  return null
}

// readable, and still unique where the disk ignores case or the name is long
const fileName = (project: string) =>
  `${encodeURIComponent(project).slice(0, 80)}-${createHash('sha256').update(project).digest('hex').slice(0, 16)}`

export class ProjectPages {
  constructor(private readonly dir: string) {}

  private file(project: string): string {
    return join(this.dir, `${fileName(project)}.json`)
  }

  private imagesDir(project: string): string {
    return join(this.dir, `${fileName(project)}.images`)
  }

  // a page that cannot be read throws, so a save never replaces it with an empty one
  get(project: string): ProjectPage {
    const file = this.file(project)
    if (!existsSync(file)) return { rev: 0, goal: '', brief: '', decisions: [], material: [] }
    const page = checkProjectPage(JSON.parse(readFileSync(file, 'utf-8')))
    if (!page.ok) throw new Error(`${file}: ${page.error}`)
    return page.value
  }

  // no await between the check and the write, so two saves cannot pass with the same rev
  save(project: string, page: ProjectPage): { ok: true; page: ProjectPage } | { ok: false; current: ProjectPage } {
    const current = this.get(project)
    if (page.rev !== current.rev) return { ok: false, current }
    const next = { ...page, rev: current.rev + 1 }
    mkdirSync(this.dir, { recursive: true, mode: 0o700 })
    writePrivateFile(this.file(project), JSON.stringify(next, null, 2))
    return { ok: true, page: next }
  }

  addImage(project: string, bytes: Uint8Array): { ok: true; id: string } | { ok: false; error: string } {
    const kind = imageKind(bytes)
    if (!kind) return { ok: false, error: 'Only PNG, JPEG, WebP and GIF images' }
    const dir = this.imagesDir(project)
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    if (readdirSync(dir).length >= MAX_IMAGES) return { ok: false, error: `A project keeps up to ${MAX_IMAGES} images` }
    const id = `${randomBytes(16).toString('hex')}.${kind}`
    writePrivateFile(join(dir, id), bytes)
    return { ok: true, id }
  }

  private imageFile(project: string, id: string): string | null {
    if (!IMAGE_ID_RE.test(id)) return null
    const file = join(this.imagesDir(project), id)
    return existsSync(file) ? file : null
  }

  image(project: string, id: string): { bytes: Uint8Array<ArrayBuffer>; type: string } | null {
    const file = this.imageFile(project, id)
    return file ? { bytes: new Uint8Array(readFileSync(file)), type: IMAGE_TYPES[id.slice(id.indexOf('.') + 1)] } : null
  }

  removeImage(project: string, id: string): boolean {
    const file = this.imageFile(project, id)
    if (file) rmSync(file, { force: true })
    return file !== null
  }

  remove(project: string): void {
    rmSync(this.file(project), { force: true })
    rmSync(this.imagesDir(project), { recursive: true, force: true })
  }
}
