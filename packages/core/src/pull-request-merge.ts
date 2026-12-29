import type { FoundPullRequest, MergeMethod } from './cw-types.js'
import { ghFailureReason, type Runner } from './task-review.js'

const METHODS: Array<{ method: MergeMethod; allowed: string }> = [
  { method: 'merge', allowed: 'mergeCommitAllowed' },
  { method: 'squash', allowed: 'squashMergeAllowed' },
  { method: 'rebase', allowed: 'rebaseMergeAllowed' },
]

export const isMergeMethod = (v: unknown): v is MergeMethod => METHODS.some(m => m.method === v)

export const repoOf = (pr: FoundPullRequest) => new URL(pr.url).pathname.split('/').slice(1, 3).join('/')

// the ways the repository lets this person merge, their usual one first
export async function readMergeOptions(run: Runner, cwd: string, pr: FoundPullRequest): Promise<{ ok: true; methods: MergeMethod[] } | { ok: false; error: string }> {
  const result = await run('gh', ['repo', 'view', repoOf(pr), '--json', [...METHODS.map(m => m.allowed), 'viewerDefaultMergeMethod'].join(',')], cwd)
  if (result.code !== 0) return { ok: false, error: ghFailureReason(result) }
  try {
    const raw = JSON.parse(result.stdout) as Record<string, unknown>
    const usual = String(raw.viewerDefaultMergeMethod).toLowerCase()
    const methods = METHODS.filter(m => raw[m.allowed] === true).map(m => m.method)
    return { ok: true, methods: methods.sort((a, b) => Number(b === usual) - Number(a === usual)) }
  } catch {
    return { ok: false, error: 'gh returned unexpected output' }
  }
}

export type MergeResult = { ok: true; merged: boolean } | { ok: false; status: 409 | 502; error: string }

// merges the commit the person confirmed; merged is false when GitHub put it in a merge queue instead
export async function mergePullRequest(run: Runner, cwd: string, o: { method: MergeMethod; head: string }, read: () => Promise<FoundPullRequest | null>): Promise<MergeResult> {
  const pr = await read()
  if (!pr) return { ok: false, status: 409, error: 'Could not find that pull request in this session' }
  if (pr.headRefOid !== o.head) return { ok: false, status: 409, error: `#${pr.number} has new commits: look at them before merging` }
  if (pr.merge !== 'ready') return { ok: false, status: 409, error: `#${pr.number} is not ready to merge any more` }
  const result = await run('gh', ['pr', 'merge', pr.url, `--${o.method}`, '--match-head-commit', o.head], cwd)
  // gh can fail or time out after GitHub merged, so GitHub has the last word
  const merged = (await read())?.state === 'MERGED'
  if (result.code !== 0 && !merged) return { ok: false, status: 502, error: ghFailureReason(result) }
  return { ok: true, merged }
}
