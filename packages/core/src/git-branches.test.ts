import { describe, it, expect } from 'vitest'
import type { Runner, RunResult } from './task-review.js'
import { checkBaseName, readRepoDefault, resolveStartBase, readRemoteBranches, remoteBranchExists, searchBranches } from './git-branches.js'

const ok = (stdout: string): RunResult => ({ code: 0, stdout, stderr: '' })
const DAY = 86_400

describe('checkBaseName', () => {
  it('takes a branch name with or without origin/ and gives it back with origin/', () => {
    expect(checkBaseName('develop')).toBe('origin/develop')
    expect(checkBaseName('origin/feature/sourcing-plus')).toBe('origin/feature/sourcing-plus')
    expect(checkBaseName('  release/v1.7.0 ')).toBe('origin/release/v1.7.0')
  })

  it('refuses what is not a branch name', () => {
    for (const bad of ['', '-x', 'a..b', 'a b', 'a;rm', 'feat/', 'x.lock', 'origin/', '$(id)', 'a\\nb']) expect(checkBaseName(bad)).toBeNull()
  })
})

describe('readRemoteBranches', () => {
  it("reads origin's branches newest first, without HEAD", async () => {
    const run: Runner = async (_bin, args) => args[0] === 'for-each-ref'
      ? ok(`origin/HEAD\t${10 * DAY}\norigin/develop\t${9 * DAY}\norigin\t0\norigin/story/x-be-1\t${8 * DAY}\norigin/main\t${2 * DAY}\n`)
      : ok('')
    expect(await readRemoteBranches(run, '/repo')).toEqual([
      { name: 'develop', at: 9 * DAY * 1000 },
      { name: 'story/x-be-1', at: 8 * DAY * 1000 },
      { name: 'main', at: 2 * DAY * 1000 },
    ])
  })
})

describe('searchBranches', () => {
  it('finds among every branch by its words, newest first, 20 at most', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ name: `feature/sourcing-${i}`, at: i }))
    const found = searchBranches([...many, { name: 'develop', at: 99 }], 'SOURCING')
    expect(found).toHaveLength(20)
    expect(found[0].name).toBe('feature/sourcing-29')
    expect(searchBranches(many, 'plus sourcing')).toEqual([])
  })
})

describe('readRepoDefault', () => {
  it("reads origin/HEAD, the branch a task starts from when nothing is set", async () => {
    const run: Runner = async () => ok('origin/main\n')
    expect(await readRepoDefault(run, '/repo')).toBe('main')
    expect(await readRepoDefault(async () => ({ code: 128, stdout: '', stderr: '' }), '/repo')).toBeNull()
  })
})

describe('remoteBranchExists', () => {
  it("asks git for origin's ref", async () => {
    const calls: string[][] = []
    const run: Runner = async (_bin, args) => { calls.push(args); return args.includes('refs/remotes/origin/develop') ? ok('abc\n') : { code: 1, stdout: '', stderr: '' } }
    expect(await remoteBranchExists(run, '/repo', 'origin/develop')).toBe(true)
    expect(await remoteBranchExists(run, '/repo', 'origin/nope')).toBe(false)
    expect(calls[0]).toEqual(['rev-parse', '--verify', '--quiet', 'refs/remotes/origin/develop'])
  })
})

describe('resolveStartBase', () => {
  const run: Runner = async (_bin, args) => args.includes('refs/remotes/origin/develop') || args.includes('refs/remotes/origin/feature/sourcing-plus') ? ok('abc\n') : { code: 1, stdout: '', stderr: '' }
  it("takes the task's own pick, else the project's, else none (CW's default)", async () => {
    expect(await resolveStartBase(run, '/repo', 'feature/sourcing-plus', 'develop')).toEqual({ base: 'origin/feature/sourcing-plus' })
    expect(await resolveStartBase(run, '/repo', undefined, 'develop')).toEqual({ base: 'origin/develop' })
    expect(await resolveStartBase(run, '/repo', '', null)).toEqual({ base: null })
  })
  it('refuses a bad name or a branch origin does not have', async () => {
    expect(await resolveStartBase(run, '/repo', 'a;b', null)).toEqual({ error: 'Invalid base branch "a;b"' })
    expect(await resolveStartBase(run, '/repo', 'devlop', null)).toEqual({ error: 'origin/devlop does not exist. Fetch the branches or check the name.' })
  })
})
