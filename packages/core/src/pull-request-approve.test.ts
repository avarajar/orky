import { describe, it, expect } from 'vitest'
import type { FoundPullRequest } from './cw-types.js'
import { approvePullRequest } from './pull-request-approve.js'
import type { Runner, RunResult } from './task-review.js'

const HEAD = 'a'.repeat(40)
const pr = (over: Partial<FoundPullRequest> = {}): FoundPullRequest => ({
  status: 'found', number: 41, title: 'Fix auth', author: 'ana', url: 'https://github.com/o/r/pull/41', state: 'OPEN',
  isDraft: false, baseRefName: 'dev', headRefOid: HEAD, checks: 'passing', review: null, merge: 'blocked', viewer: { author: false, approval: null }, ...over,
})
const recorder = (result: RunResult = { code: 0, stdout: '{}', stderr: '' }) => {
  const calls: string[][] = []
  const run: Runner = async (bin, args) => { calls.push([bin, ...args]); return result }
  return { run, calls }
}
// each reading of the pull request in turn
const reads = (...list: Array<FoundPullRequest | null>) => async () => list.shift() ?? null

describe('approvePullRequest', () => {
  it('approves exactly the commit that was seen and does nothing else', async () => {
    const { run, calls } = recorder()
    expect(await approvePullRequest(run, '/repo', HEAD, reads(pr()))).toEqual({ ok: true })
    expect(calls).toEqual([['gh', 'api', '-X', 'POST', 'repos/o/r/pulls/41/reviews', '-f', 'event=APPROVE', '-f', `commit_id=${HEAD}`]])
  })

  it('refuses one that is closed, has new commits, is your own or is gone, without calling gh', async () => {
    const { run, calls } = recorder()
    for (const read of [reads(pr({ state: 'MERGED' })), reads(pr({ headRefOid: 'b'.repeat(40) })), reads(pr({ viewer: { author: true, approval: null } })), reads(null)]) {
      expect(await approvePullRequest(run, '/repo', HEAD, read)).toMatchObject({ ok: false, status: 409 })
    }
    expect(calls).toEqual([])
  })

  it('does not approve the same commit twice', async () => {
    const { run, calls } = recorder()
    expect(await approvePullRequest(run, '/repo', HEAD, reads(pr({ viewer: { author: false, approval: 'latest' } })))).toEqual({ ok: true })
    expect(calls).toEqual([])
  })

  it('trusts GitHub over a gh that failed after approving', async () => {
    const { run } = recorder({ code: 1, stdout: '', stderr: 'timed out' })
    expect(await approvePullRequest(run, '/repo', HEAD, reads(pr(), pr({ viewer: { author: false, approval: 'latest' } })))).toEqual({ ok: true })
    expect(await approvePullRequest(run, '/repo', HEAD, reads(pr(), pr()))).toEqual({ ok: false, status: 502, error: 'timed out' })
  })
})
