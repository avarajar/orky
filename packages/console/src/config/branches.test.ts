import { describe, it, expect } from 'vitest'
import { baseHint, branchesUrl, cleanBranch } from './branches.js'

describe('branches', () => {
  it('asks the server for the branches matching what was typed', () => {
    expect(branchesUrl('my app', ' feature/sour ')).toBe('/api/cw/branches/my%20app?q=feature%2Fsour')
    expect(branchesUrl('triton', 'dev', true)).toBe('/api/cw/branches/triton?q=dev&fetch=1')
  })

  it('reads a typed branch without origin/ and spaces', () => {
    expect(cleanBranch(' origin/develop ')).toBe('develop')
    expect(cleanBranch('')).toBe('')
  })

  it("says where a task starts when the field is left empty", () => {
    expect(baseHint({ baseBranch: 'develop', repoDefault: 'main' })).toBe('develop (project)')
    expect(baseHint({ baseBranch: null, repoDefault: 'main' })).toBe('main (repo default)')
    expect(baseHint({ baseBranch: null, repoDefault: null })).toBe('the repo default')
    expect(baseHint(null)).toBe('the repo default')
  })
})
