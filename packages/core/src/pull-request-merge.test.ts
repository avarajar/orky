import { describe, it, expect } from 'vitest'
import type { FoundPullRequest } from './cw-types.js'
import { mergePullRequest, readMergeOptions } from './pull-request-merge.js'
import type { Runner, RunResult } from './task-review.js'

const HEAD = 'a'.repeat(40)
const pr = (over: Partial<FoundPullRequest> = {}): FoundPullRequest => ({
  status: 'found', number: 41, title: 'Fix auth', author: 'ana', url: 'https://github.com/o/r/pull/41', state: 'OPEN',
  isDraft: false, baseRefName: 'dev', headRefOid: HEAD, checks: 'passing', review: 'APPROVED', merge: 'ready', ...over,
})
const ok = (stdout = ''): RunResult => ({ code: 0, stdout, stderr: '' })
const recorder = (result: RunResult) => {
  const calls: string[][] = []
  const run: Runner = async (bin, args) => { calls.push([bin, ...args]); return result }
  return { run, calls }
}
// each reading of the pull request in turn
const reads = (...list: Array<FoundPullRequest | null>) => async () => list.shift() ?? null

describe('readMergeOptions', () => {
  it('lists the methods the repository allows, the viewer default first', async () => {
    const { run, calls } = recorder(ok(JSON.stringify({ mergeCommitAllowed: true, squashMergeAllowed: true, rebaseMergeAllowed: false, viewerDefaultMergeMethod: 'SQUASH' })))
    expect(await readMergeOptions(run, '/repo', pr())).toEqual({ ok: true, methods: ['squash', 'merge'] })
    expect(calls[0].slice(0, 4)).toEqual(['gh', 'repo', 'view', 'o/r'])
  })

  it('says why gh could not answer', async () => {
    expect(await readMergeOptions(recorder({ code: 1, stdout: '', stderr: 'not found' }).run, '/repo', pr())).toEqual({ ok: false, error: 'not found' })
  })
})

describe('mergePullRequest', () => {
  it('merges exactly the commit that was confirmed, without admin rights or deleting the branch', async () => {
    const { run, calls } = recorder(ok())
    expect(await mergePullRequest(run, '/repo', { method: 'squash', head: HEAD }, reads(pr(), pr({ state: 'MERGED', merge: null })))).toEqual({ ok: true, merged: true })
    expect(calls).toEqual([['gh', 'pr', 'merge', 'https://github.com/o/r/pull/41', '--squash', '--match-head-commit', HEAD]])
  })

  it('refuses one that is not ready, has new commits or is gone, without calling gh', async () => {
    const { run, calls } = recorder(ok())
    for (const read of [reads(pr({ merge: 'conflicts' })), reads(pr({ headRefOid: 'b'.repeat(40) })), reads(null)]) {
      expect(await mergePullRequest(run, '/repo', { method: 'merge', head: HEAD }, read)).toMatchObject({ ok: false, status: 409 })
    }
    expect(calls).toEqual([])
  })

  it('tells a merge queue from a merge', async () => {
    expect(await mergePullRequest(recorder(ok()).run, '/repo', { method: 'merge', head: HEAD }, reads(pr(), pr()))).toEqual({ ok: true, merged: false })
  })

  it('trusts GitHub over a gh that failed after merging', async () => {
    const failed = recorder({ code: 1, stdout: '', stderr: 'timed out' }).run
    expect(await mergePullRequest(failed, '/repo', { method: 'merge', head: HEAD }, reads(pr(), pr({ state: 'MERGED' })))).toEqual({ ok: true, merged: true })
    expect(await mergePullRequest(failed, '/repo', { method: 'merge', head: HEAD }, reads(pr(), pr()))).toEqual({ ok: false, status: 502, error: 'timed out' })
  })
})
