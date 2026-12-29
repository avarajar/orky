import type { FoundPullRequest } from './cw-types.js'
import { repoOf } from './pull-request-merge.js'
import { ghFailureReason, type Runner } from './task-review.js'

export type ApproveResult = { ok: true } | { ok: false; status: 409 | 502; error: string }

// approves the commit the person saw, and nothing else: no comment, no merge
export async function approvePullRequest(run: Runner, cwd: string, head: string, read: () => Promise<FoundPullRequest | null>): Promise<ApproveResult> {
  const pr = await read()
  if (!pr) return { ok: false, status: 409, error: 'Could not find that pull request in this session' }
  if (pr.state !== 'OPEN') return { ok: false, status: 409, error: `#${pr.number} is not open any more` }
  if (pr.headRefOid !== head) return { ok: false, status: 409, error: `#${pr.number} has new commits: look at them before approving` }
  if (pr.viewer?.author) return { ok: false, status: 409, error: 'GitHub does not let you approve your own pull request' }
  if (pr.viewer?.approval === 'latest') return { ok: true }
  const result = await run('gh', ['api', '-X', 'POST', `repos/${repoOf(pr)}/pulls/${pr.number}/reviews`, '-f', 'event=APPROVE', '-f', `commit_id=${head}`], cwd)
  // gh can time out after GitHub took the approval
  if (result.code !== 0 && (await read())?.viewer?.approval !== 'latest') return { ok: false, status: 502, error: ghFailureReason(result) }
  return { ok: true }
}
