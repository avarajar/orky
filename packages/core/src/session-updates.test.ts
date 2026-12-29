import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { CWSession } from './cw-types.js'
import type { ToolCallResult } from './mcp-proxy.js'
import type { RunResult } from './task-review.js'
import {
  SessionUpdates, excerptOf, issueFields, lineDiff, linearIssueId, snapshotChanges, notionPageId, parseGithubLines, parseLinearComments, parseNotionComments, pasteText, sourcesFor, terminalSafe,
  type ClosedSession,
  type PullRef,
} from './session-updates.js'

const session = (over: Partial<CWSession> = {}): CWSession => ({
  project: 'app', account: 'work', worktree: '/w', source: 'linear', source_url: 'https://linear.app/acme/issue/ABC-12/fix-it',
  ...over,
} as CWSession)

const linearAnswer = (comments: object[]): ToolCallResult => ({ ok: true, texts: [JSON.stringify({ comments, hasNextPage: false })] })
const comment = (id: string, name = 'Ana', authorId = 'u-ana') => ({ id, body: `body ${id}`, createdAt: `2026-12-16T10:0${id.length}:00Z`, author: { id: authorId, name }, quotedText: null })

const NOTION_XML = [
  '<discussions total-count="1" shown-count="1">',
  '<discussion id="discussion://p/b/d" comment-count="2" resolved="false" type="comment" context="inline" text-context="The login...flow">',
  '<comment id="c-1" url="https://app.notion.com/p/abc?d=d&amp;pvs=42" user-url="user://u1/lina@acme.com" datetime="2026-12-16T09:00:00.000Z">Can we &lt;skip&gt; this?</comment>',
  '<comment id="c-2" url="https://app.notion.com/p/abc" user-url="user://u2/me@acme.com" datetime="2026-12-16T09:05:00.000Z" by-you="true">Yes</comment>',
  '</discussion>',
  '</discussions>',
].join('\n')

describe('links', () => {
  it('reads the Linear issue, the Notion page and the pull requests', () => {
    expect(linearIssueId('https://linear.app/acme/issue/abc-12/title')).toBe('ABC-12')
    expect(notionPageId('https://www.notion.so/acme/Spec-0123456789abcdef0123456789abcdef?pvs=4')).toBe('0123456789abcdef0123456789abcdef')
    expect(notionPageId('https://evil.example/0123456789abcdef0123456789abcdef')).toBeNull()
    const sources = sourcesFor(session(), [{ url: 'https://github.com/acme/app/pull/7' }, { url: 'https://github.com/acme/app/pull/7' }])
    expect(sources.map(s => s.key)).toEqual(['linear:ABC-12', 'github:acme/app#7'])
    expect(sourcesFor(session({ source: 'notion', source_url: 'https://acme.notion.site/Doc-0123456789abcdef0123456789abcdef' }), []).map(s => s.key))
      .toEqual(['notion:0123456789abcdef0123456789abcdef'])
  })
})

describe('parsers', () => {
  it('reads Linear comments and flags the person\'s own', () => {
    const items = parseLinearComments([JSON.stringify({ comments: [comment('a'), comment('b', 'Me', 'u-me')] })], 'ABC-12', 'https://l', 'u-me')
    expect(items).toEqual([
      { id: 'linear:a', source: 'linear', where: 'ABC-12', url: 'https://l', author: 'Ana', body: 'body a', at: '2026-12-16T10:01:00Z' },
      { id: 'linear:b', source: 'linear', where: 'ABC-12', url: 'https://l', author: 'Me', body: 'body b', at: '2026-12-16T10:01:00Z', own: true },
    ])
    expect(() => parseLinearComments(['not json'], 'x', 'u', null)).toThrow()
  })

  it('reads Notion discussions from the JSON envelope', () => {
    const items = parseNotionComments([JSON.stringify({ suggested_edits_status: 'x', text: NOTION_XML })], 'https://page')
    expect(items).toEqual([
      { id: 'notion:c-1', source: 'notion', where: 'Notion page', url: 'https://app.notion.com/p/abc?d=d&pvs=42', author: 'lina@acme.com', body: 'Can we <skip> this?', at: '2026-12-16T09:00:00.000Z', context: 'The login...flow' },
      { id: 'notion:c-2', source: 'notion', where: 'Notion page', url: 'https://app.notion.com/p/abc', author: 'me@acme.com', body: 'Yes', at: '2026-12-16T09:05:00.000Z', context: 'The login...flow', own: true },
    ])
    expect(parseNotionComments(['<discussions total-count="0" shown-count="0">\n</discussions>'], 'u')).toEqual([])
  })

  it('reads gh lines, words empty verdicts and drops empty comment-only reviews', () => {
    const reviews = [
      JSON.stringify({ id: 1, user: 'bob', body: '', state: 'APPROVED', at: '2026-12-16T08:00:00Z', url: 'https://gh/1' }),
      JSON.stringify({ id: 2, user: 'bob', body: '', state: 'COMMENTED', at: '2026-12-16T08:00:00Z', url: 'https://gh/2' }),
      JSON.stringify({ id: 3, user: 'me', body: 'nit', state: 'COMMENTED', at: '2026-12-16T08:00:00Z', url: 'https://gh/3' }),
    ].join('\n')
    expect(parseGithubLines(reviews, 'review', 'PR #7', 'me')).toEqual([
      { id: 'github:review:1', source: 'github', where: 'PR #7', author: 'bob', body: 'Approved', at: '2026-12-16T08:00:00Z', url: 'https://gh/1' },
      { id: 'github:review:3', source: 'github', where: 'PR #7', author: 'me', body: 'nit', at: '2026-12-16T08:00:00Z', url: 'https://gh/3', own: true },
    ])
    expect(parseGithubLines(`${JSON.stringify({ id: 9, user: 'ana', body: 'why?', at: 't', url: 'u', path: 'src/a.ts' })}\n`, 'review-comment', 'PR #7', null))
      .toEqual([{ id: 'github:review-comment:9', source: 'github', where: 'PR #7', author: 'ana', body: 'why?', at: 't', url: 'u', context: 'src/a.ts' }])
  })
})

describe('paste text', () => {
  it('strips escape and control characters from someone else\'s text', () => {
    expect(terminalSafe('a\x1b[31mred\x07\r\nb\tc')).toBe('a[31mred\nb\tc')
    expect(pasteText({ id: 'x', source: 'linear', where: 'ABC-12', author: 'Ana', body: 'Fix \x1b]0;x\x07it', at: '2026-12-16T10:05:00Z', url: 'https://l', state: 'new', context: 'the button' }))
      .toBe('Ana commented on Linear ABC-12 (2026-12-16 10:05):\nOn: the button\nFix ]0;xit\nhttps://l')
  })
})

function setup(over: { calls?: () => ToolCallResult; run?: (args: string[]) => RunResult; paste?: boolean; file?: string; s?: CWSession; prs?: PullRef[]; live?: string[]; closed?: ClosedSession[]; issue?: () => ToolCallResult } = {}) {
  let clock = Date.parse('2026-12-16T12:00:00Z')
  const pasted: string[] = []
  const file = over.file ?? join(mkdtempSync(join(tmpdir(), 'updates-')), 'session-updates.json')
  let answer = linearAnswer([comment('a')])
  const toolCalls: string[] = []
  const fresh: Array<[string, string[]]> = []
  const updates = new SessionUpdates({
    file,
    liveKeys: () => over.live ?? ['app::task-abc'],
    closedSessions: () => over.closed ?? [],
    onNew: (key, items) => { fresh.push([key, items.map(i => i.id)]) },
    getSession: () => over.s ?? session(),
    configDir: (a) => `/cfg/${a}`,
    paste: (_p, _s, text) => { pasted.push(text); return over.paste ?? true },
    pullRequests: async () => over.prs ?? [],
    callTool: async (_dir, _c, tool) => {
      toolCalls.push(tool)
      if (tool === 'whoami') return { ok: true, texts: [JSON.stringify({ user: { id: 'u-me' } })] }
      if (tool === 'get_issue' && over.issue) return over.issue()
      return over.calls ? over.calls() : answer
    },
    run: async (_bin, args) => (over.run ? over.run(args) : { code: 0, stdout: '', stderr: '' }),
    now: () => clock,
  })
  return { updates, pasted, file, toolCalls, fresh, advance: (ms: number) => { clock += ms }, answer: (a: ToolCallResult) => { answer = a } }
}

describe('SessionUpdates', () => {
  it('does not take a re-signed file link for an edit', async () => {
    const signed = (sig: string) => ({ ...comment('a'), body: `See ![shot](https://uploads.example.test/a/b.png?signature=${sig}&expires=1)` })
    const t = setup()
    t.answer(linearAnswer([signed('one')]))
    await t.updates.tick()
    t.answer(linearAnswer([signed('two')]))
    await t.updates.check('app', 'task-abc')
    expect(t.updates.counts()).toEqual({})
    expect(snapshotChanges({ key: 'k', source: 'linear', where: 'X-1', url: 'u', ref: 'X-1' }, { text: 'img https://u.test/f.png?s=1' }, { text: 'img https://u.test/f.png?s=2' }, 'T')).toEqual([])
  })

  it('brings an edited comment back as new, and keeps the person\'s own edits quiet', async () => {
    const t = setup()
    await t.updates.tick()
    t.answer(linearAnswer([{ ...comment('a'), body: 'body a, edited', updatedAt: '2026-12-16T11:00:00Z' }, comment('ccc', 'Me', 'u-me')]))
    await t.updates.check('app', 'task-abc')
    expect(t.updates.view('app', 'task-abc').items.find(i => i.id === 'linear:a')).toMatchObject({ state: 'new', edited: true, body: 'body a, edited', at: '2026-12-16T11:00:00Z' })
    t.answer(linearAnswer([{ ...comment('a'), body: 'body a, edited' }, { ...comment('ccc', 'Me', 'u-me'), body: 'mine, edited' }]))
    await t.updates.check('app', 'task-abc')
    expect(t.updates.view('app', 'task-abc').items.find(i => i.id === 'linear:ccc')).toMatchObject({ state: 'seen', body: 'mine, edited' })
    expect(t.fresh.map(([, ids]) => ids)).toEqual([['linear:a']])
  })

  it('counts a changed description or title, and shows a new status without counting it', async () => {
    let issue = { title: 'Keys', description: 'Rotate them', status: 'Todo' }
    const t = setup({ issue: () => ({ ok: true, texts: [JSON.stringify(issue)] }) })
    await t.updates.tick()
    expect(t.updates.view('app', 'task-abc').sources[0]).toMatchObject({ title: 'Keys', snapshot: { text: 'Rotate them', status: 'Todo' } })
    issue = { title: 'Keys', description: 'Rotate them', status: 'In Progress' }
    await t.updates.check('app', 'task-abc')
    expect(t.updates.counts()).toEqual({})
    expect(t.fresh).toEqual([])
    expect(t.updates.statuses()).toEqual({ 'app::task-abc': 'In Progress' })
    issue = { title: 'API keys', description: 'Rotate them\nWith a grace window', status: 'In Progress' }
    await t.updates.check('app', 'task-abc')
    const items = t.updates.view('app', 'task-abc').items.filter(i => i.kind)
    expect(items.map(i => [i.kind, i.body, i.state])).toEqual(expect.arrayContaining([['status', 'Todo → In Progress', 'seen'], ['title', 'Keys → API keys', 'new'], ['edit', '+ With a grace window', 'new']]))
    expect(t.updates.counts()).toEqual({ 'app::task-abc': 2 })
  })

  it('stops counting status changes an earlier version saved as new', () => {
    const t = setup()
    const saved = { id: 's', source: 'linear', where: 'ABC-1', author: 'Status', body: 'Todo → Done', at: 'T', url: null, state: 'new' }
    writeFileSync(t.file, JSON.stringify({ 'app::task-abc': { items: [{ ...saved, kind: 'status' }, { ...saved, id: 'e', kind: 'edit' }], sources: {}, touchedAt: '2026-12-16T12:00:00Z' } }))
    expect(setup({ file: t.file }).updates.counts()).toEqual({ 'app::task-abc': 1 })
  })

  it('reads a closed session every 10 minutes, hourly once it has not been opened for 15 days, and says what is new', async () => {
    const recent = setup({ live: [], closed: [{ key: 'app::task-abc', lastOpened: '2026-12-10T12:00:00Z' }] })
    await recent.updates.tick()
    const first = recent.toolCalls.length
    expect(first).toBeGreaterThan(0)
    recent.answer(linearAnswer([comment('a'), comment('bb')]))
    recent.advance(3 * 60_000)
    await recent.updates.tick()
    expect(recent.toolCalls.length).toBe(first) // a live session would be read again by now
    recent.advance(7 * 60_000)
    await recent.updates.tick()
    expect(recent.updates.counts()).toEqual({ 'app::task-abc': 1 })
    expect(recent.fresh).toEqual([['app::task-abc', ['linear:bb']]])

    const old = setup({ live: [], closed: [{ key: 'app::task-abc', lastOpened: '2026-11-01T12:00:00Z' }] })
    await old.updates.tick()
    const calls = old.toolCalls.length
    old.advance(30 * 60_000)
    await old.updates.tick()
    expect(old.toolCalls.length).toBe(calls)
    old.advance(30 * 60_000)
    await old.updates.tick()
    expect(old.toolCalls.length).toBeGreaterThan(calls)
  })

  it('reads a live session at its own pace even when it is also listed as closed', async () => {
    const t = setup({ closed: [{ key: 'app::task-abc', lastOpened: '2026-11-01T12:00:00Z' }] })
    await t.updates.tick()
    const calls = t.toolCalls.length
    t.advance(3 * 60_000)
    await t.updates.tick()
    expect(t.toolCalls.length).toBeGreaterThan(calls)
  })

  it('takes a baseline, then counts only what others write later', async () => {
    const t = setup()
    await t.updates.tick()
    expect(t.updates.counts()).toEqual({})
    expect(t.updates.view('app', 'task-abc').items.map(i => i.state)).toEqual(['history'])

    t.answer(linearAnswer([comment('a'), comment('bb'), comment('ccc', 'Me', 'u-me')]))
    await t.updates.tick()
    expect(t.updates.counts()).toEqual({}) // not due yet
    t.advance(3 * 60_000)
    await t.updates.tick()
    expect(t.updates.counts()).toEqual({ 'app::task-abc': 1 })
    const view = t.updates.view('app', 'task-abc')
    expect(view.items.map(i => [i.id, i.state])).toEqual([['linear:ccc', 'seen'], ['linear:bb', 'new'], ['linear:a', 'history']])
    expect(view.sources[0]).toMatchObject({ key: 'linear:ABC-12', state: 'ok', baselined: true, failures: 0 })
  })

  it('marks seen, sends to the terminal and keeps it across restarts', async () => {
    const t = setup()
    await t.updates.tick()
    t.answer(linearAnswer([comment('a'), comment('bb'), comment('ccc')]))
    await t.updates.check('app', 'task-abc')
    expect(t.updates.counts()).toEqual({ 'app::task-abc': 2 })
    expect(t.updates.markSeen('app', 'task-abc', ['linear:bb'])).toBe(1)
    expect(t.updates.send('app', 'task-abc', 'linear:ccc')).toBe('sent')
    expect(t.pasted[0]).toContain('Ana commented on Linear ABC-12')
    expect(t.updates.counts()).toEqual({})
    expect(t.updates.send('app', 'task-abc', 'nope')).toBe('unknown')

    const again = setup({ file: t.file })
    expect(again.updates.view('app', 'task-abc').items).toHaveLength(3)
    expect(JSON.parse(readFileSync(t.file, 'utf-8'))['app::task-abc'].sources['linear:ABC-12'].baselined).toBe(true)
  })

  it('says when there is no terminal to send to', async () => {
    const t = setup({ paste: false })
    await t.updates.tick()
    t.answer(linearAnswer([comment('a'), comment('bb')]))
    await t.updates.check('app', 'task-abc')
    expect(t.updates.send('app', 'task-abc', 'linear:bb')).toBe('no_terminal')
    expect(t.updates.counts()).toEqual({ 'app::task-abc': 1 })
  })

  it('keeps a failing source\'s error and backs off after three failures', async () => {
    const t = setup({ calls: () => ({ ok: false, state: 'needs_auth', detail: 'Sign in to Linear again' }) })
    for (let i = 0; i < 3; i++) { await t.updates.tick(); t.advance(3 * 60_000) }
    expect(t.updates.view('app', 'task-abc').sources[0]).toMatchObject({ state: 'needs_auth', detail: 'Sign in to Linear again', failures: 3, baselined: false })
    const before = t.toolCalls.length
    await t.updates.tick()
    expect(t.toolCalls.length).toBe(before)
    t.advance(15 * 60_000)
    await t.updates.tick()
    expect(t.toolCalls.length).toBe(before + 1)
  })

  it('reads a pull request\'s comments, inline comments and reviews with gh', async () => {
    const seen: string[][] = []
    const t = setup({
      s: session({ source: '', source_url: '' }),
      prs: [{ url: 'https://github.com/acme/app/pull/7', title: 'Rotate keys', review: 'CHANGES_REQUESTED' }],
      run: (args) => {
        seen.push(args)
        if (args[1] === 'user') return { code: 0, stdout: 'me\n', stderr: '' }
        if (args[2].includes('/issues/')) return { code: 0, stdout: `${JSON.stringify({ id: 1, user: 'ana', body: 'hi', at: '2026-12-16T08:00:00Z', url: 'u' })}\n`, stderr: '' }
        return { code: 0, stdout: '', stderr: '' }
      },
    })
    await t.updates.tick()
    expect(seen[0]).toEqual(['api', 'user', '--jq', '.login'])
    expect(seen.filter(a => a[1] === '--paginate').map(a => a[2])).toEqual(['repos/acme/app/issues/7/comments?per_page=100', 'repos/acme/app/pulls/7/comments?per_page=100', 'repos/acme/app/pulls/7/reviews?per_page=100'])
    expect(seen.some(a => a[1] === 'repos/acme/app/pulls/7')).toBe(true)
    expect(t.updates.view('app', 'task-abc').items).toMatchObject([{ id: 'github:issue:1', where: 'PR #7', state: 'history' }])
  })

  it('reports gh failing', async () => {
    const t = setup({ s: session({ source: '', source_url: '' }), prs: [{ url: 'https://github.com/acme/app/pull/7', title: 'Rotate keys', review: 'CHANGES_REQUESTED' }], run: () => ({ code: 1, stdout: '', stderr: 'HTTP 404: Not Found\n' }) })
    await t.updates.tick()
    expect(t.updates.view('app', 'task-abc').sources[0]).toMatchObject({ state: 'error', detail: 'HTTP 404: Not Found' })
  })
})

describe('source details', () => {
  it('keeps the last lines of a review comment\'s hunk on the side it was written', () => {
    const hunk = '@@ -40,4 +40,5 @@ export function check(id) {\n   const stored = await keys.get(id)\n-  return a == b\n+  if (hash === stored) {\n+    return true'
    expect(excerptOf(hunk, 'src/keys.ts', 43)).toEqual({
      path: 'src/keys.ts', line: 43,
      lines: [{ n: 41, text: '  const stored = await keys.get(id)' }, { n: 42, text: '  if (hash === stored) {' }, { n: 43, text: '    return true' }],
    })
    expect(excerptOf('', 'a.ts', 3)).toBeUndefined()
    expect(excerptOf(hunk, 'a.ts', null)).toBeUndefined()
  })

  it('adds the excerpt to an inline review comment only', () => {
    const row = { id: 5, user: 'dleon', body: 'Use a constant-time compare', at: '2026-12-16T08:00:00Z', url: 'u', path: 'src/keys.ts', line: 2, side: 'RIGHT', hunk: '@@ -1,2 +1,2 @@\n a\n+b' }
    expect(parseGithubLines(JSON.stringify(row), 'review-comment', 'PR #7', null)[0].excerpt).toEqual({ path: 'src/keys.ts', line: 2, lines: [{ n: 1, text: 'a' }, { n: 2, text: 'b' }] })
    expect(parseGithubLines(JSON.stringify({ ...row, side: 'LEFT' }), 'review-comment', 'PR #7', null)[0].excerpt).toBeUndefined()
  })

  it('reads an issue\'s title, description and status from get_issue', () => {
    expect(issueFields(['nope', JSON.stringify({ id: 'X-1', title: ' Rotate keys ', description: 'Do it', status: 'In Progress' })]))
      .toEqual({ title: 'Rotate keys', snapshot: { text: 'Do it', title: 'Rotate keys', status: 'In Progress' } })
    expect(issueFields([JSON.stringify({ id: 'X-1' })])).toBeNull()
  })

  it('diffs lines, leaving the common ones out', () => {
    expect(lineDiff('a\nb\nc\nd', 'a\nB\nc\nd\ne')).toBe('- b\n+ B\n+ e')
    expect(lineDiff('same', 'same')).toBe('')
    expect(lineDiff('', Array.from({ length: 50 }, (_, i) => `l${i}`).join('\n'), 3)).toBe('+ l0\n+ l1\n+ l2\n… 47 more changed lines')
  })

  it('turns a changed description or status into updates, and keeps the first copy quiet', () => {
    const src = { key: 'linear:ABC-1', source: 'linear' as const, where: 'ABC-1', url: 'u', ref: 'ABC-1' }
    expect(snapshotChanges(src, undefined, { text: 'x', status: 'Todo' }, 'T')).toEqual([])
    const items = snapshotChanges(src, { text: 'one\ntwo', status: 'Todo' }, { text: 'one\nthree', status: 'In Progress' }, 'T')
    expect(items.map(i => [i.kind, i.author, i.body])).toEqual([['status', 'Status', 'Todo → In Progress'], ['edit', 'Description', '- two\n+ three']])
    expect(snapshotChanges(src, { text: 'same', status: 'Todo' }, { text: 'same ', status: 'Todo' }, 'T')).toEqual([])
    // a copy saved before titles were kept says nothing about the title
    expect(snapshotChanges(src, { text: 'same' }, { text: 'same', title: 'Keys' }, 'T')).toEqual([])
  })

  it('carries a pull request\'s title and verdict', () => {
    expect(sourcesFor(session({ source: '', source_url: '' }), [{ url: 'https://github.com/acme/app/pull/7', title: 'Rotate keys', review: 'APPROVED' }])[0])
      .toMatchObject({ title: 'Rotate keys', verdict: 'approved' })
  })
})
