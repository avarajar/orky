import { describe, it, expect } from 'vitest'
import type { AutoApproveView, FoundPullRequest, TaskReviewState } from '@forge-dev/core'
import { approvalNote, approveBlocker, mergeBlocker, prFacts, prStatus, reviewNote, rowStatus, settledReviews, updatedText } from './review.js'

const pr = (over: Partial<FoundPullRequest>): FoundPullRequest => ({
  status: 'found', number: 41, title: 'Fix auth', author: 'ana', url: 'https://github.com/o/r/pull/41', state: 'OPEN',
  isDraft: false, baseRefName: 'dev', headRefOid: 'a'.repeat(40), checks: 'none', review: null, merge: 'blocked', ...over,
})

const state = (prs: FoundPullRequest[]): TaskReviewState => ({
  workspace: 'ready', branch: 'fix-auth', base: 'origin/dev', uncommitted: 0, commits: 1, upstream: 'origin/fix-auth', unpushed: 0,
  diff: null, pr: prs[0] ?? { status: 'none' }, prs, github: null, closeWarnings: [],
})

describe('prFacts', () => {
  it('reads base, review, conflicts, checks, review and author', () => {
    expect(prFacts(pr({ checks: 'passing', review: 'APPROVED' }))).toBe('→ dev · approved · no conflicts · checks pass · @ana')
    expect(prFacts(pr({ merge: 'conflicts', author: null }))).toBe('→ dev')
    expect(prFacts(pr({ state: 'MERGED', merge: null, baseRefName: 'uat', review: 'CHANGES_REQUESTED' }))).toBe('→ uat · changes requested · @ana')
  })
})

describe('prStatus', () => {
  it.each<[Partial<FoundPullRequest>, string]>([
    [{ state: 'MERGED', merge: null }, 'Merged'],
    [{ state: 'CLOSED', merge: null }, 'Closed'],
    [{ isDraft: true }, 'Draft'],
    [{ merge: 'ready' }, 'Ready to merge'],
    [{ merge: 'conflicts', checks: 'failing' }, 'Conflicts'],
    [{ checks: 'failing' }, 'Checks failing'],
    [{ review: 'CHANGES_REQUESTED' }, 'Changes requested'],
    [{ checks: 'pending' }, 'Checks running'],
    [{ merge: 'behind' }, 'Behind base'],
    [{ review: 'REVIEW_REQUIRED' }, 'Needs review'],
    [{ merge: 'checking' }, 'Open'],
  ])('%o reads %s', (over, label) => {
    expect(prStatus(pr(over)).label).toBe(label)
  })
})

describe('approvalNote', () => {
  it('says whether the approval covers the latest commit', () => {
    expect(approvalNote(pr({}))).toBeNull()
    expect(approvalNote(pr({ viewer: { author: false, approval: null } }))).toBeNull()
    expect(approvalNote(pr({ viewer: { author: false, approval: 'latest' } }))?.label).toBe('Approved by you')
    expect(approvalNote(pr({ viewer: { author: false, approval: 'earlier' } }))?.label).toContain('New commits')
  })
})

const auto = (over: Partial<AutoApproveView>): AutoApproveView => ({ on: true, state: 'waiting', detail: '', at: '1', head: 'a'.repeat(40), verdicts: [], ...over })

describe('reviewNote', () => {
  const approved = pr({ viewer: { author: false, approval: 'latest' } })
  it('says when the approval was automatic, only for the commit it approved', () => {
    expect(reviewNote(approved, auto({ state: 'approved' }))?.label).toBe('Approved automatically')
    expect(reviewNote(approved, auto({ state: 'approved', head: 'b' }))?.label).toBe('Approved by you')
    expect(reviewNote(approved, undefined)?.label).toBe('Approved by you')
  })
  it('says when changes are missing, until a new commit arrives', () => {
    expect(reviewNote(pr({}), auto({ state: 'missing' }))?.label).toBe('Changes missing')
    expect(reviewNote(pr({}), auto({ state: 'missing', head: 'b' }))).toBeNull()
    expect(reviewNote(pr({}), auto({}))).toBeNull()
  })
})

describe('settledReviews', () => {
  it('names only the checks that just ended', () => {
    const before = { a: auto({}), b: auto({ state: 'missing', at: '2' }) }
    const after = { a: auto({ state: 'approved', at: '3' }), b: before.b, c: auto({ at: '3' }) }
    expect(settledReviews(before, after).map(([key]) => key)).toEqual(['a'])
  })
})

describe('approveBlocker', () => {
  it('stops only on your own pull request or one you already approved', () => {
    expect(approveBlocker(pr({}))).toBeNull()
    expect(approveBlocker(pr({ merge: 'conflicts', viewer: { author: false, approval: null } }))).toBeNull()
    expect(approveBlocker(pr({ viewer: { author: true, approval: null } }))).toContain('your own')
    expect(approveBlocker(pr({ viewer: { author: false, approval: 'latest' } }))).toContain('You approved')
  })
})

describe('mergeBlocker', () => {
  it('is null only when GitHub lets it merge', () => {
    expect(mergeBlocker(pr({ merge: 'ready' }))).toBeNull()
    expect(mergeBlocker(pr({ merge: 'conflicts' }))).toBe('Not ready: conflicts')
    expect(mergeBlocker(pr({ merge: 'blocked', review: 'REVIEW_REQUIRED' }))).toBe('Not ready: needs review')
    expect(mergeBlocker(pr({ merge: 'blocked' }))).toContain('rules')
    expect(mergeBlocker(pr({ merge: 'checking' }))).toContain('still working')
  })
})

describe('updatedText', () => {
  it('counts from the last reading', () => {
    expect([0, 20, 130].map(s => updatedText(0, s * 1000))).toEqual(['Updated just now', 'Updated 20 s ago', 'Updated 2 min ago'])
  })
})

describe('rowStatus', () => {
  it('names every pull request when a branch has several', () => {
    expect(rowStatus(state([pr({ number: 42, baseRefName: 'uat' }), pr({ state: 'MERGED' })]))).toBe('#42 → uat open · #41 → dev merged')
  })

  it('names two and counts the rest', () => {
    expect(rowStatus(state([pr({ number: 44 }), pr({ number: 43 }), pr({ number: 42 }), pr({})]))).toBe('#44 → dev open · #43 → dev open · +2 more')
  })

  it('keeps the one-pull-request line', () => {
    expect(rowStatus(state([pr({ checks: 'failing' })]))).toBe('PR #41 open · checks failing')
  })
})
