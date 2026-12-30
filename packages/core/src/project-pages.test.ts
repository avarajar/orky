import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_IMAGE_BYTES, ProjectPages, checkProjectPage, imageKind, type ProjectPage } from './project-pages.js'
import { projectPagesRoutes } from './project-pages-routes.js'

const PNG = Buffer.from('\x89PNG\r\n\x1a\n rest', 'latin1')
const IMAGE = `${'a'.repeat(32)}.png`
const page = (extra: Partial<ProjectPage> = {}): ProjectPage => ({
  rev: 0,
  title: 'Lantern',
  goal: 'Light the way',
  brief: 'A lamp.',
  leftOut: 'Batteries',
  decisions: [{ id: 'd1', text: 'Use oil', at: 1000, from: 'Pick a fuel', sessionDir: 'task-fuel' }],
  material: [
    { id: 'm1', kind: 'note', title: 'Idea', note: 'Warm light', from: 'You' },
    { id: 'm2', kind: 'figma', title: 'Sketch', url: 'https://www.figma.com/file/1', from: 'www.figma.com' },
    { id: 'm3', kind: 'image', title: 'Pasted image', image: IMAGE, from: 'Pasted' },
    { id: 'm4', kind: 'file', title: 'plan.pdf', from: 'Chosen' },
  ],
  ...extra,
})

let dir: string
let pages: ProjectPages
let app: ReturnType<typeof projectPagesRoutes>
const known = new Set(['lantern', 'Lantern', '../up', 'ñandú 1'])

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'orky-project-pages-'))
  pages = new ProjectPages(join(dir, 'project-pages'))
  app = projectPagesRoutes(pages, p => known.has(p))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const put = (project: string, body: unknown) => app.request(`/${encodeURIComponent(project)}`, { method: 'PUT', body: typeof body === 'string' ? body : JSON.stringify(body) })
const upload = (project: string, body: BodyInit) => app.request(`/${encodeURIComponent(project)}/images`, { method: 'POST', body })

describe('checkProjectPage', () => {
  it('keeps every field it knows and drops the rest', () => {
    expect(checkProjectPage({ ...page(), extra: 1 })).toEqual({ ok: true, value: page() })
  })

  it.each<[string, unknown]>([
    ['not an object', []],
    ['no rev', { ...page(), rev: undefined }],
    ['a rev that is not a whole number', page({ rev: 1.5 })],
    ['no goal', { ...page(), goal: undefined }],
    ['a long goal', page({ goal: 'x'.repeat(501) })],
    ['a long brief', page({ brief: 'x'.repeat(50_001) })],
    ['decisions that are not a list', { ...page(), decisions: {} }],
    ['a decision without a time', { ...page(), decisions: [{ id: 'd', text: 'x', from: '' }] }],
    ['a null item', { ...page(), material: [null] }],
    ['an unknown kind', { ...page(), material: [{ id: 'm', kind: 'video', title: '', from: '' }] }],
    ['a script link', { ...page(), material: [{ id: 'm', kind: 'link', title: '', from: '', url: 'javascript:alert(1)' }] }],
    ['an image path', { ...page(), material: [{ id: 'm', kind: 'image', title: '', from: '', image: '../../x.png' }] }],
    ['a repeated id', { ...page(), decisions: [page().decisions[0], page().decisions[0]] }],
    ['too many items', { ...page(), decisions: Array.from({ length: 501 }, (_, i) => ({ id: `d${i}`, text: '', at: 0, from: '' })) }],
  ])('refuses %s', (_name, value) => expect(checkProjectPage(value).ok).toBe(false))
})

describe('project pages', () => {
  it('starts empty, saves and reads back', async () => {
    expect(await (await app.request('/lantern')).json()).toEqual({ rev: 0, goal: '', brief: '', decisions: [], material: [] })
    const saved = await put('lantern', page())
    expect(saved.status).toBe(200)
    expect(await saved.json()).toEqual(page({ rev: 1 }))
    expect(new ProjectPages(join(dir, 'project-pages')).get('lantern')).toEqual(page({ rev: 1 }))
  })

  it('answers a stale save with the page as it is now', async () => {
    await put('lantern', page())
    const stale = await put('lantern', page({ goal: 'Other tab' }))
    expect(stale.status).toBe(409)
    expect(await stale.json()).toEqual({ error: expect.any(String), page: page({ rev: 1 }) })
    expect((await put('lantern', page({ rev: 9 }))).status).toBe(409)
  })

  it('answers 400 for a wrong shape, bad JSON or a page that is too big, and 404 for an unknown project', async () => {
    for (const body of [{ rev: 0 }, '{', 'x'.repeat(2 * 1024 * 1024 + 1)]) {
      const res = await put('lantern', body)
      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error: expect.any(String) })
    }
    expect((await app.request('/nowhere')).status).toBe(404)
    expect((await put('nowhere', page())).status).toBe(404)
    expect((await upload('nowhere', PNG)).status).toBe(404)
    expect((await app.request(`/nowhere/images/${IMAGE}`)).status).toBe(404)
  })

  it('keeps names apart and inside its own folder', async () => {
    for (const name of known) expect((await put(name, page({ goal: name }))).status).toBe(200)
    for (const name of known) expect(pages.get(name).goal).toBe(name)
    expect(readdirSync(dir)).toEqual(['project-pages'])
    expect(new Set(readdirSync(join(dir, 'project-pages')).map(f => f.toLowerCase())).size).toBe(known.size)
    pages.save('x'.repeat(400), page())
  })

  it('never replaces a page it cannot read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await put('lantern', page())
    const file = join(dir, 'project-pages', readdirSync(join(dir, 'project-pages'))[0])
    writeFileSync(file, '{ half')
    expect((await app.request('/lantern')).status).toBe(500)
    expect((await put('lantern', page())).status).toBe(500)
    vi.restoreAllMocks()
  })

  it('removes a page with its images, and only that one', async () => {
    await put('lantern', page())
    await put('Lantern', page())
    await upload('lantern', PNG)
    pages.remove('lantern')
    expect(pages.get('lantern').rev).toBe(0)
    expect(pages.get('Lantern').rev).toBe(1)
    expect(readdirSync(join(dir, 'project-pages'))).toHaveLength(1)
  })
})

describe('project images', () => {
  it('knows an image by its bytes', () => {
    expect(imageKind(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpg')
    expect(imageKind(Buffer.from('GIF89a..'))).toBe('gif')
    expect(imageKind(Buffer.from('RIFF1234WEBPVP8 '))).toBe('webp')
    expect(imageKind(Buffer.from('RIFF1234WAVEfmt '))).toBeNull()
    expect(imageKind(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull()
    expect(imageKind(new Uint8Array())).toBeNull()
  })

  it('stores, serves and removes one', async () => {
    const { id } = await (await upload('lantern', PNG)).json() as { id: string }
    expect(id).toMatch(/^[a-f0-9]{32}\.png$/)
    const res = await app.request(`/lantern/images/${id}`)
    expect(res.headers.get('content-type')).toBe('image/png')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(Buffer.from(await res.arrayBuffer())).toEqual(PNG)
    expect((await app.request(`/Lantern/images/${id}`)).status).toBe(404)
    expect((await app.request(`/lantern/images/${id}`, { method: 'DELETE' })).status).toBe(200)
    expect((await app.request(`/lantern/images/${id}`)).status).toBe(404)
    expect((await app.request(`/lantern/images/${id}`, { method: 'DELETE' })).status).toBe(404)
  })

  it('refuses other files, more than 10 MB and ids that are paths', async () => {
    expect((await upload('lantern', '<svg/>')).status).toBe(400)
    expect((await upload('lantern', '')).status).toBe(400)
    const full = Buffer.alloc(MAX_IMAGE_BYTES)
    PNG.copy(full)
    expect((await upload('lantern', full)).status).toBe(200)
    expect((await upload('lantern', Buffer.concat([full, PNG]))).status).toBe(413)
    writeFileSync(join(dir, 'secret.png'), 'secret')
    for (const id of ['..%2F..%2Fsecret.png', '%2e%2e%2fsecret.png', 'secret.png', `${'a'.repeat(32)}.svg`]) {
      expect((await app.request(`/lantern/images/${id}`)).status).toBe(404)
      expect((await app.request(`/lantern/images/${id}`, { method: 'DELETE' })).status).toBe(404)
    }
    expect(existsSync(join(dir, 'secret.png'))).toBe(true)
  })
})
