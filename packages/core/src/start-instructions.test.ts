import { describe, it, expect, beforeEach, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Hono } from 'hono'
import { checkConfig, cleanNotionMarkup, compose, isNotionUrl, NOTION_FETCH, pageFromFetch, StartInstructions } from './start-instructions.js'
import { startInstructionsRoutes } from './start-instructions-routes.js'

const PAGE = 'https://www.notion.so/acme/Workflow-0123456789abcdef0123456789abcdef'

let dir: string
let cwHome: string
let run: ReturnType<typeof vi.fn>
let store: StartInstructions

const fetched = (text: string, title = 'Workflow') => ({
  text: '',
  toolResults: [{ tool: NOTION_FETCH, input: { id: PAGE }, text: JSON.stringify({ title, text: `<page><properties/><content>${text}</content></page>` }) }],
})

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'start-instr-'))
  cwHome = join(dir, 'cw')
  mkdirSync(join(cwHome, 'accounts', 'meridian', 'templates'), { recursive: true })
  run = vi.fn()
  store = new StartInstructions({
    file: join(dir, 'start-instructions.json'),
    cwHome,
    projectAccount: (p) => (p === 'triton' ? 'meridian' : null),
    run,
    now: () => new Date('2026-12-15T12:00:00Z'),
  })
})

describe('checkConfig', () => {
  it('takes Notion links only, once each, and never a snapshot', () => {
    expect(checkConfig({ text: 'x', links: [{ url: PAGE, snapshot: 'forged' }] })).toEqual({ text: 'x', links: [{ url: PAGE }] })
    expect(checkConfig({ text: '', links: [{ url: 'https://example.com/a' }] })).toBeNull()
    expect(checkConfig({ text: '', links: [{ url: PAGE }, { url: PAGE }] })).toBeNull()
    expect(checkConfig({ text: 'x'.repeat(70_000), links: [] })).toBeNull()
  })

  it('knows Notion hosts', () => {
    expect(isNotionUrl('https://acme.notion.site/Page-1')).toBe(true)
    expect(isNotionUrl('https://app.notion.com/p/35986bec470381de94fcf53d7aa4b0a1')).toBe(true)
    expect(isNotionUrl('http://www.notion.so/x')).toBe(false)
    expect(isNotionUrl('https://notion.so.evil.com/x')).toBe(false)
  })
})

describe('cleanNotionMarkup', () => {
  // the shapes notion-fetch gives, with made-up ids and names
  const PAGE = [
    '<callout icon="🌳" color="green_bg">',
    'Revision 2, with comments from <mention url="user://0000/someone@example.com">Some One</mention>. Needed by <date start="2026-11-06" />.',
    '</callout>',
    '',
    '<table-of-contents />',
    '',
    '1. <span discussion-urls="discussion://a/b/c,discussion://a/b/d">A ticket merges to </span><span discussion-urls="discussion://a/b/c"><code>develop</code></span> once.',
    '<p>',
    'Seven rules hold. ',
    '</p>',
    '```mermaid',
    'flowchart TB',
    '  s1["<span>kept as is</span>"]',
    '```',
  ].join('\n')

  it('drops comment threads, mentions, callouts and layout tags, keeping their words', () => {
    const clean = cleanNotionMarkup(PAGE)
    expect(clean).toContain('Revision 2, with comments from Some One. Needed by 2026-11-06.')
    expect(clean).toContain('1. A ticket merges to <code>develop</code> once.')
    expect(clean).toContain('Seven rules hold.')
    expect(clean).not.toMatch(/discussion-urls|<mention|<callout|<\/callout>|table-of-contents|<p>|<\/p>|<date/)
  })

  it('leaves code blocks alone', () => {
    expect(cleanNotionMarkup(PAGE)).toContain('```mermaid\nflowchart TB\n  s1["<span>kept as is</span>"]\n```')
  })

  it('cleans what compose pastes, so a snapshot read before this still reaches sessions clean', () => {
    const out = compose({ text: '', links: [{ url: 'https://www.notion.so/x', title: 'RFC', snapshot: PAGE, readAt: '2026-12-16T00:15:00Z' }] })
    expect(out).not.toContain('discussion-urls')
    expect(out).toContain('A ticket merges to <code>develop</code> once.')
  })
})

describe('compose and pageFromFetch', () => {
  it('puts the text first, then each page read with its link and date, and skips unread ones', () => {
    const out = compose({ text: 'Rules', links: [{ url: PAGE, title: 'Flow', snapshot: 'Step 1', readAt: '2026-12-10T00:00:00Z' }, { url: 'https://acme.notion.site/b' }] })
    expect(out).toBe(`Rules\n\n## Flow\n(${PAGE}, read 2026-12-10)\n\nStep 1`)
  })

  it('reads the content block of a fetch, or the raw text', () => {
    expect(pageFromFetch(JSON.stringify({ title: 'T', text: '<page><content>\nBody\n</content></page>' }))).toEqual({ title: 'T', text: 'Body' })
    expect(pageFromFetch('plain page')).toEqual({ text: 'plain page' })
  })
})

describe('StartInstructions', () => {
  it('writes the account file CW reads and removes it when emptied', () => {
    store.save({ kind: 'account', name: 'meridian' }, { text: 'Rules', links: [] })
    const file = join(cwHome, 'accounts', 'meridian', 'templates', 'start.md')
    expect(readFileSync(file, 'utf-8')).toBe('Rules\n')
    store.save({ kind: 'account', name: 'meridian' }, { text: '', links: [] })
    expect(existsSync(file)).toBe(false)
  })

  it("writes a project's START.md and shows what it inherits before it has its own", () => {
    store.save({ kind: 'account', name: 'meridian' }, { text: 'Account rules', links: [] })
    const before = store.view({ kind: 'project', name: 'triton' })
    expect(before.config).toBeNull()
    expect(before.inherits?.account).toBe('meridian')
    expect(before.composed).toBe('Account rules')
    store.save({ kind: 'project', name: 'triton' }, { text: 'Triton rules', links: [] })
    expect(readFileSync(join(cwHome, 'sessions', 'triton', 'START.md'), 'utf-8')).toBe('Triton rules\n')
    expect(store.view({ kind: 'project', name: 'triton' }).inherits).toBeNull()
  })

  it('shows the legacy templates and moves them to a backup only when imported', () => {
    const tpl = join(cwHome, 'accounts', 'meridian', 'templates')
    writeFileSync(join(tpl, 'work_init.md'), 'merge train')
    writeFileSync(join(tpl, 'work_resume.md'), 'merge train resume')
    const s = { kind: 'account' as const, name: 'meridian' }
    expect(store.view(s).legacy.map(l => l.name)).toEqual(['work_init.md', 'work_resume.md'])
    store.save(s, { text: 'x', links: [] })
    expect(existsSync(join(tpl, 'work_init.md'))).toBe(true)
    store.save(s, { text: 'x', links: [] }, true)
    expect(existsSync(join(tpl, 'work_init.md'))).toBe(false)
    expect(readdirSync(join(tpl, 'backup')).sort()).toEqual(['work_init.md.2026-12-15T12-00-00-000Z', 'work_resume.md.2026-12-15T12-00-00-000Z'])
    expect(store.view(s).legacy).toEqual([])
  })

  it('reads a page under the project account and keeps it only when asked', async () => {
    const s = { kind: 'project' as const, name: 'triton' }
    store.save(s, { text: '', links: [{ url: PAGE }] })
    run.mockResolvedValueOnce(fetched('Step 1'))
    const candidate = await store.refresh(s, PAGE)
    expect(run.mock.calls[0][0]).toMatchObject({ account: 'meridian', allowedTools: [NOTION_FETCH], keepToolResults: [NOTION_FETCH] })
    expect(candidate).toMatchObject({ snapshot: 'Step 1', previous: null, title: 'Workflow' })
    expect(existsSync(join(cwHome, 'sessions', 'triton', 'START.md'))).toBe(false)
    const view = store.keep(s, PAGE)
    expect(view.config?.links[0]).toMatchObject({ title: 'Workflow', snapshot: 'Step 1', readAt: '2026-12-15T12:00:00.000Z' })
    expect(readFileSync(join(cwHome, 'sessions', 'triton', 'START.md'), 'utf-8')).toContain('Step 1')
  })

  it('keeps the old snapshot and notes the error when a read fails', async () => {
    const s = { kind: 'account' as const, name: 'meridian' }
    store.save(s, { text: '', links: [{ url: PAGE }] })
    run.mockResolvedValueOnce(fetched('v1'))
    await store.refresh(s, PAGE)
    store.keep(s, PAGE)
    run.mockResolvedValueOnce({ text: 'Notion is not connected', toolResults: [] })
    await expect(store.refresh(s, PAGE)).rejects.toThrow(/Notion is not connected/)
    const link = store.view(s).config?.links[0]
    expect(link?.snapshot).toBe('v1')
    expect(link?.error).toMatch(/Notion is not connected/)
    expect(() => store.keep(s, PAGE)).toThrow(/refresh first/)
  })

  it('keeps snapshots across saves that list the same link', async () => {
    const s = { kind: 'account' as const, name: 'meridian' }
    store.save(s, { text: '', links: [{ url: PAGE }] })
    run.mockResolvedValueOnce(fetched('v1'))
    await store.refresh(s, PAGE)
    store.keep(s, PAGE)
    store.save(s, { text: 'new text', links: [{ url: PAGE }] })
    expect(store.view(s).composed).toContain('v1')
  })
})

describe('routes', () => {
  const app = () => {
    const a = new Hono()
    a.route('/si', startInstructionsRoutes(store))
    return a
  }

  it('rejects a bad scope and a non-Notion link', async () => {
    expect((await app().request('/si/team/x')).status).toBe(400)
    const res = await app().request('/si/account/meridian', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: '', links: [{ url: 'https://x.com' }] }) })
    expect(res.status).toBe(400)
  })

  it('saves, then answers a failed read with 502', async () => {
    const put = await app().request('/si/account/meridian', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'Rules', links: [{ url: PAGE }] }) })
    expect(put.status).toBe(200)
    expect((await put.json() as { composed: string }).composed).toBe('Rules')
    run.mockRejectedValueOnce(new Error('timeout'))
    const r = await app().request('/si/account/meridian/refresh', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: PAGE }) })
    expect(r.status).toBe(502)
  })
})
