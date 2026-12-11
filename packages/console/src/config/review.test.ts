import { describe, it, expect } from 'vitest'
import type { FoundPullRequest, TaskReviewState } from '@forge-dev/core'
import { prFacts, rowStatus } from './review.js'

const pr = (over: Partial<FoundPullRequest>): FoundPullRequest => ({
  status: 'found', number: 41, title: 'Fix auth', author: 'ana', url: 'https://github.com/o/r/pull/41', state: 'OPEN',
  isDraft: false, baseRefName: 'dev', headRefOid: 'a'.repeat(40), checks: 'none', review: null, ...over,
})

const state = (prs: FoundPullRequest[]): TaskReviewState => ({
  workspace: 'ready', branch: 'fix-auth', base: 'origin/dev', uncommitted: 0, commits: 1, upstream: 'origin/fix-auth', unpushed: 0,
  diff: null, pr: prs[0] ?? { status: 'none' }, prs, github: null, closeWarnings: [],
})

describe('prFacts', () => {
  it('reads base, state, checks, review and author', () => {
    expect(prFacts(pr({ checks: 'passing', review: 'APPROVED' }))).toBe('→ dev · open · checks pass · approved · @ana')
    expect(prFacts(pr({ isDraft: true, author: null }))).toBe('→ dev · draft')
    expect(prFacts(pr({ state: 'MERGED', baseRefName: 'uat', review: 'CHANGES_REQUESTED' }))).toBe('→ uat · merged · changes requested · @ana')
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
