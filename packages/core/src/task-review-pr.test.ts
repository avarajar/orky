import { describe, it, expect } from 'vitest'
import { readPullRequestsForBranch, readPullRequestsWithCommit, readPullRequestByNumber, mainPullRequest, mergeReadiness, createLimiter, type Runner, type RunResult } from './task-review.js'

interface Call { bin: string; args: string[]; cwd: string }

const fakeRunner = (result: RunResult, calls: Call[] = []): Runner => async (bin, args, cwd) => {
  calls.push({ bin, args, cwd })
  return result
}

const rawPr = {
  number: 41, title: 'Fix auth', author: { login: 'jose' }, state: 'OPEN', url: 'https://github.com/o/r/pull/41', isDraft: true, baseRefName: 'develop',
  headRefOid: 'b'.repeat(40), reviewDecision: 'CHANGES_REQUESTED',
  statusCheckRollup: [{ __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'FAILURE' }],
}

const FIELDS = 'number,title,author,state,url,isDraft,baseRefName,headRefOid,reviewDecision,statusCheckRollup,mergeable,mergeStateStatus'

describe('readPullRequestsWithCommit', () => {
  it('asks GitHub for the pull requests that contain the commit, in every state', async () => {
    const calls: Call[] = []
    const run = fakeRunner({ code: 0, stdout: JSON.stringify([rawPr]), stderr: '' }, calls)
    expect(await readPullRequestsWithCommit(run, '/repo', 'd'.repeat(40))).toMatchObject([{ status: 'found', number: 41 }])
    expect(calls).toEqual([{
      bin: 'gh', cwd: '/repo',
      args: ['pr', 'list', '--search', 'd'.repeat(40), '--state', 'all', '--limit', '20', '--json', FIELDS],
    }])
  })
})

describe('readPullRequestsForBranch', () => {
  it('lists every pull request of the branch in every state, with title and author', async () => {
    const calls: Call[] = []
    const uat = { ...rawPr, number: 42, baseRefName: 'uat', title: 'To uat', author: { login: 'ana' } }
    const run = fakeRunner({ code: 0, stdout: JSON.stringify([uat, rawPr]), stderr: '' }, calls)
    expect(await readPullRequestsForBranch(run, '/repo', 'task/fix-auth')).toEqual([
      {
        status: 'found', number: 42, title: 'To uat', author: 'ana', url: 'https://github.com/o/r/pull/41', state: 'OPEN', isDraft: true,
        baseRefName: 'uat', headRefOid: 'b'.repeat(40), checks: 'failing', review: 'CHANGES_REQUESTED', merge: 'checking',
      },
      {
        status: 'found', number: 41, title: 'Fix auth', author: 'jose', url: 'https://github.com/o/r/pull/41', state: 'OPEN', isDraft: true,
        baseRefName: 'develop', headRefOid: 'b'.repeat(40), checks: 'failing', review: 'CHANGES_REQUESTED', merge: 'checking',
      },
    ])
    expect(calls).toEqual([{
      bin: 'gh', cwd: '/repo',
      args: ['pr', 'list', '--head', 'task/fix-auth', '--state', 'all', '--limit', '20', '--json', FIELDS],
    }])
  })

  it('is an empty list when the branch has none', async () => {
    const run = fakeRunner({ code: 0, stdout: '[]', stderr: '' })
    expect(await readPullRequestsForBranch(run, '/repo', 'x')).toEqual([])
  })

  it('maps an empty review decision and a missing author to null', async () => {
    const run = fakeRunner({ code: 0, stdout: JSON.stringify([{ ...rawPr, reviewDecision: '', author: null }]), stderr: '' })
    expect(await readPullRequestsForBranch(run, '/repo', 'x')).toMatchObject([{ review: null, author: null }])
  })

  it('reports gh missing', async () => {
    const run = fakeRunner({ code: 127, stdout: '', stderr: 'ENOENT' })
    expect(await readPullRequestsForBranch(run, '/repo', 'x')).toEqual({ status: 'unavailable', reason: 'gh is not installed' })
  })

  it('reports the first line of stderr when gh fails', async () => {
    const run = fakeRunner({ code: 4, stdout: '', stderr: '\nTo get started with GitHub CLI, please run:  gh auth login\nmore\n' })
    expect(await readPullRequestsForBranch(run, '/repo', 'x')).toEqual({
      status: 'unavailable', reason: 'To get started with GitHub CLI, please run:  gh auth login',
    })
  })

  it('reports output it cannot parse', async () => {
    const run = fakeRunner({ code: 0, stdout: 'not json', stderr: '' })
    expect(await readPullRequestsForBranch(run, '/repo', 'x')).toEqual({ status: 'unavailable', reason: 'gh returned unexpected output' })
  })
})

describe('mergeReadiness', () => {
  const open = { ...rawPr, isDraft: false, reviewDecision: '', mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN' }
  it.each([
    [{}, 'ready'],
    [{ mergeStateStatus: 'HAS_HOOKS' }, 'ready'],
    [{ mergeStateStatus: 'UNSTABLE' }, 'blocked'],
    [{ mergeStateStatus: 'BLOCKED', reviewDecision: 'REVIEW_REQUIRED' }, 'blocked'],
    [{ mergeStateStatus: 'BEHIND' }, 'behind'],
    [{ mergeStateStatus: 'DIRTY', mergeable: 'CONFLICTING' }, 'conflicts'],
    [{ mergeStateStatus: 'UNKNOWN', mergeable: 'UNKNOWN' }, 'checking'],
    [{ isDraft: true }, 'blocked'],
    [{ reviewDecision: 'CHANGES_REQUESTED' }, 'blocked'],
    [{ mergeStateStatus: undefined, mergeable: undefined }, 'checking'],
    [{ isDraft: true, mergeable: 'CONFLICTING' }, 'conflicts'],
    [{ state: 'MERGED', mergeStateStatus: 'UNKNOWN' }, null],
  ])('%o is %s', (over, expected) => {
    expect(mergeReadiness({ ...open, ...over })).toBe(expected)
  })
})

describe('mainPullRequest', () => {
  const pr = (number: number, state: 'OPEN' | 'MERGED' | 'CLOSED') => ({ status: 'found' as const, number, title: '', author: null, url: '', state, isDraft: false, baseRefName: 'dev', headRefOid: '', checks: 'none' as const, review: null, merge: null })

  it('takes the newest open one, else the newest', () => {
    expect(mainPullRequest([pr(3, 'MERGED'), pr(2, 'OPEN'), pr(1, 'OPEN')])).toMatchObject({ number: 2 })
    expect(mainPullRequest([pr(3, 'MERGED'), pr(2, 'CLOSED')])).toMatchObject({ number: 3 })
    expect(mainPullRequest([])).toEqual({ status: 'none' })
  })
})

describe('readPullRequestByNumber', () => {
  it('views the pull request by number', async () => {
    const calls: Call[] = []
    const run = fakeRunner({ code: 0, stdout: JSON.stringify({ ...rawPr, state: 'MERGED', isDraft: false }), stderr: '' }, calls)
    expect(await readPullRequestByNumber(run, '/repo', '41')).toMatchObject({ status: 'found', number: 41, state: 'MERGED', isDraft: false })
    expect(calls[0].args).toEqual(['pr', 'view', '41', '--json', FIELDS])
  })

  it('is unavailable when gh fails', async () => {
    const run = fakeRunner({ code: 1, stdout: '', stderr: 'no pull requests found' })
    expect(await readPullRequestByNumber(run, '/repo', '9')).toEqual({ status: 'unavailable', reason: 'no pull requests found' })
  })
})

describe('createLimiter', () => {
  it('never runs more than max tasks at once and runs them all', async () => {
    const limit = createLimiter(2)
    let active = 0
    let peak = 0
    const task = (value: number) => limit(async () => {
      active++
      peak = Math.max(peak, active)
      await new Promise(resolve => setTimeout(resolve, 5))
      active--
      return value
    })
    expect(await Promise.all([1, 2, 3, 4, 5, 6].map(task))).toEqual([1, 2, 3, 4, 5, 6])
    expect(peak).toBe(2)
  })

  it('releases its slot when a task throws', async () => {
    const limit = createLimiter(1)
    await expect(limit(async () => { throw new Error('boom') })).rejects.toThrow('boom')
    expect(await limit(async () => 'next')).toBe('next')
  })
})
