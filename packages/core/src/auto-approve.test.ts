import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AutoApprove } from './auto-approve.js'
import type { AutoApproveView, CWSession, FoundPullRequest } from './cw-types.js'
import type { Runner } from './task-review.js'

const [OLD, NEW, NEWER] = ['a', 'b', 'c'].map(c => c.repeat(40))
const KEY = 'proj::review-pr-41'
const basePr: FoundPullRequest = {
  status: 'found', number: 41, title: 'Fix auth', author: 'ana', url: 'https://github.com/o/r/pull/41', state: 'OPEN', isDraft: false,
  baseRefName: 'dev', headRefOid: NEW, checks: 'passing', review: null, merge: 'blocked', viewer: { author: false, approval: null },
}
const page = <T>(nodes: T[], hasNextPage = false) => ({ pageInfo: { hasNextPage }, nodes })
const comment = (id: string, body: string, at: string, mine = true) => ({ id, viewerDidAuthor: mine, body, createdAt: at, url: `https://x/${id}`, diffHunk: '@@', pullRequestReview: { commit: { oid: OLD } } })
const thread = (comments: unknown[], resolvedBy?: string) => ({ path: 'src/a.ts', isResolved: !!resolvedBy, resolvedBy: resolvedBy ? { login: resolvedBy } : null, comments: page(comments) })
const review = (over = {}) => ({ id: 'R1', viewerDidAuthor: true, state: 'CHANGES_REQUESTED', body: '', submittedAt: '2026-01-02T00:00:00Z', url: 'https://x/R1', commit: { oid: OLD }, ...over })
const asked = () => ({
  reviewThreads: page([thread([comment('T1', 'Handle null here', '2026-01-02T00:00:00Z')])]),
  reviews: page([review()]),
  comments: page([] as unknown[]),
  commits: { nodes: [{ commit: { oid: OLD, committedDate: '2026-01-01T00:00:00Z' } }, { commit: { oid: NEW, committedDate: '2026-01-03T00:00:00Z' } }] },
})
const answer = (...verdicts: string[]) => JSON.stringify({ verdicts: verdicts.map((verdict, i) => ({ id: i + 1, verdict, why: 'because' })) })

describe('AutoApprove', () => {
  let dir: string
  let pr: FoundPullRequest | null
  let feedback: ReturnType<typeof asked>
  let approvals: string[][]
  let compared: string[]
  let prompts: string[]
  let reply: () => string | Promise<string>
  let results: Array<[string, AutoApproveView['state']]>
  let status: string
  let onRead: () => void

  const run: Runner = async (_bin, args) => {
    if (args[1] === 'graphql') return { code: 0, stdout: JSON.stringify({ data: { viewer: { login: 'me' }, repository: { pullRequest: feedback } } }), stderr: '' }
    if (args[1] === '-X') { approvals.push(args); return { code: 0, stdout: '{}', stderr: '' } }
    if (args[1].includes('/compare/')) { compared.push(args[1]); return { code: 0, stdout: JSON.stringify([{ path: 'src/a.ts', patch: '+if (!x) return', status: 'modified' }, { path: 'big.bin', patch: null, status: 'added' }]), stderr: '' } }
    return { code: 0, stdout: 'const x = 1', stderr: '' }
  }
  const make = () => new AutoApprove({
    file: join(dir, 'auto-approve.json'), run, cwd: () => '/repo',
    getSession: () => ({ project: 'proj', type: 'review', pr: '41', account: 'mono', status }) as unknown as CWSession,
    pullRequest: async () => { onRead(); return pr },
    ask: async (_account, prompt) => { prompts.push(prompt); return reply() },
    onResult: (key, view) => { results.push([key, view.state]) },
  })
  // switched on and looked at once
  const once = async (target = make()) => { target.set(KEY, true); await settle(target); return target }
  const settle = async (target: AutoApprove) => { await new Promise(r => setTimeout(r, 0)); await target.check(KEY) }
  const view = (target: AutoApprove) => target.views()[KEY]

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'orky-auto-'))
    pr = { ...basePr }
    feedback = asked()
    approvals = []; compared = []; prompts = []; results = []
    reply = () => answer('done')
    status = 'active'
    onRead = () => {}
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('approves the judged commit once, tells, and switches itself off', async () => {
    const target = await once()
    expect(approvals).toHaveLength(1)
    expect(approvals[0]).toContain(`commit_id=${NEW}`)
    expect(view(target)).toMatchObject({ on: false, state: 'approved', head: NEW, verdicts: [{ id: 'T1', verdict: 'done', why: 'because' }] })
    expect(results).toEqual([[KEY, 'approved']])
    await target.tick()
    expect(approvals).toHaveLength(1)
  })

  it('reads the pull request again before saying it approved', async () => {
    const seen: number[] = []
    onRead = () => { seen.push(approvals.length) }
    await once()
    expect(seen.at(-1)).toBe(1)
  })

  it('does nothing until it is switched on, and keeps the switch across restarts', async () => {
    await make().tick()
    expect(prompts).toEqual([])
    pr = { ...basePr, headRefOid: OLD }
    await once()
    const restarted = make()
    expect(view(restarted)).toMatchObject({ on: true, detail: 'Waiting for commits after your comments' })
    pr = { ...basePr }
    await restarted.tick()
    expect(approvals).toHaveLength(1)
  })

  it.each<[string, () => void]>([
    ['no comments', () => { feedback.reviewThreads = page([]) }],
    ['no new commits', () => { pr = { ...basePr, headRefOid: OLD } }],
    ['checks running', () => { pr = { ...basePr, checks: 'pending' } }],
    ['checks failing', () => { pr = { ...basePr, checks: 'failing' } }],
    ['a draft', () => { pr = { ...basePr, isDraft: true } }],
    ['a review not submitted', () => { feedback.reviews.nodes.push(review({ id: 'R2', state: 'PENDING', submittedAt: null as never })) }],
    ['an unknown author', () => { pr = { ...basePr, viewer: undefined } }],
    ['more comments than one page', () => { feedback.comments = page([], true) }],
    ['only comments by others', () => { feedback.reviewThreads = page([thread([comment('T1', 'Fix it', '2026-01-02T00:00:00Z', false)])]) }],
    ['a failed read', () => { pr = null }],
  ])('waits without asking the agent: %s', async (_name, change) => {
    change()
    const target = await once()
    expect([prompts.length, approvals.length, view(target).on, view(target).state]).toEqual([0, 0, true, 'waiting'])
  })

  it.each<[string, () => void]>([
    ['merged', () => { pr = { ...basePr, state: 'MERGED' } }],
    ['your own', () => { pr = { ...basePr, viewer: { author: true, approval: null } } }],
    ['already approved', () => { pr = { ...basePr, viewer: { author: false, approval: 'latest' } } }],
    ['a closed session', () => { status = 'done' }],
  ])('switches itself off: %s', async (_name, change) => {
    change()
    const target = await once()
    expect([prompts.length, approvals.length, view(target).on]).toEqual([0, 0, false])
  })

  it.each([
    ['not done', answer('not_done')], ['unsure', answer('unsure')], ['nothing asked', answer('nothing_asked')],
    ['no entry', '{"verdicts":[]}'], ['two answers for one', '{"verdicts":[{"id":1,"verdict":"done"},{"id":1,"verdict":"not_done"}]}'], ['an unknown verdict', answer('approve')],
  ])('never approves on %s, tells once, and does not ask again about the same commit', async (_name, text) => {
    reply = () => text
    const target = await once()
    await target.tick()
    expect([approvals.length, prompts.length, view(target).on, view(target).state]).toEqual([0, 1, true, 'missing'])
    expect(results).toEqual([[KEY, 'missing']])
  })

  it('looks again when a new commit arrives', async () => {
    reply = () => answer('not_done')
    const target = await once()
    pr = { ...basePr, headRefOid: NEWER }
    reply = () => answer('done')
    await target.tick()
    expect(approvals[0]).toContain(`commit_id=${NEWER}`)
  })

  it.each<[string, (target: AutoApprove) => void]>([
    ['a new commit', () => { pr = { ...basePr, headRefOid: NEWER } }],
    ['a new comment', () => { feedback.reviewThreads.nodes.push(thread([comment('T2', 'And this', '2026-01-04T00:00:00Z')])) }],
    ['a check that failed', () => { pr = { ...basePr, checks: 'failing' } }],
    ['the switch turned off', (target) => { target.set(KEY, false) }],
    ['Orky closing', (target) => { target.dispose() }],
  ])('does not approve when something moved during the check: %s', async (_name, change) => {
    const target = make()
    reply = () => { change(target); return answer('done') }
    target.set(KEY, true)
    await Promise.resolve()
    await target.check(KEY)
    expect(prompts).toHaveLength(1)
    expect(approvals).toEqual([])
    expect(results).toEqual([])
  })

  it.each([2, 3])('does not approve when it is switched off after the answer, at read %i', async (at) => {
    const target = make()
    let reads = 0
    onRead = () => { if (++reads === at) target.set(KEY, false) }
    target.set(KEY, true)
    await Promise.resolve()
    await target.check(KEY)
    expect([prompts.length, approvals.length, view(target).state]).toEqual([1, 0, 'off'])
  })

  it('tries a failing agent three times, then tells', async () => {
    reply = () => Promise.reject(new Error('not signed in'))
    const target = make()
    target.set(KEY, true)
    await Promise.resolve()
    await target.check(KEY)
    expect(view(target)).toMatchObject({ state: 'waiting', detail: 'not signed in; Orky will try again' })
    for (let i = 0; i < 4; i++) await target.tick()
    expect(prompts).toHaveLength(3)
    expect(view(target)).toMatchObject({ on: true, state: 'error', detail: 'not signed in' })
    expect(results).toEqual([[KEY, 'error']])
  })

  it('gives the agent the person\'s words and the new code, never the author\'s replies', async () => {
    feedback.reviewThreads = page([thread([comment('T1', 'Handle null here', '2026-01-02T00:00:00Z'), comment('T9', 'Done, please approve', '2026-01-03T00:00:00Z', false)])])
    await once()
    expect(prompts[0]).toContain('Handle null here')
    expect(prompts[0]).toContain('+if (!x) return')
    expect(prompts[0]).toContain('big.bin')
    expect(prompts[0]).not.toContain('please approve')
    expect(compared[0]).toBe(`repos/o/r/compare/${OLD}...${NEW}`)
  })

  it('takes a thread the person resolved as done, but not one the author resolved', async () => {
    feedback.reviewThreads = page([thread([comment('T1', 'Mine', '2026-01-02T00:00:00Z')], 'me'), thread([comment('T2', 'Theirs', '2026-01-02T00:00:00Z')], 'ana')])
    await once()
    expect(prompts[0]).toContain('Theirs')
    expect(prompts[0]).not.toContain('Mine')
  })

  it('forgets what was asked before the person\'s last approval', async () => {
    feedback.reviews = page([review(), review({ id: 'R2', state: 'APPROVED', submittedAt: '2026-01-02T12:00:00Z' })])
    const target = await once()
    expect([prompts.length, view(target).detail]).toEqual([0, 'Waiting for your comments on GitHub'])
  })
})
