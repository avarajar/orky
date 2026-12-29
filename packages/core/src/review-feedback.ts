import type { FoundPullRequest } from './cw-types.js'
import { repoOf } from './pull-request-merge.js'
import { ghFailureReason, type Runner } from './task-review.js'

// one thing the person wrote on the pull request; settled: they resolved the thread themselves
export interface ReviewRequest { id: string; text: string; url: string; startedAt: string; at: string; commit: string | null; path?: string; hunk?: string; settled: boolean }

export interface ReviewFeedback {
  requests: ReviewRequest[]
  // the commit the person was looking at when they last wrote
  seenCommit: string | null
  // comments they wrote on GitHub and have not submitted
  draft: boolean
}

export type Read<T> = { ok: true; value: T } | { ok: false; error: string }

const FEEDBACK_QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  viewer { login }
  repository(owner: $owner, name: $name) { pullRequest(number: $number) {
    reviewThreads(first: 100) { pageInfo { hasNextPage } nodes {
      path isResolved resolvedBy { login }
      comments(first: 100) { pageInfo { hasNextPage } nodes { id viewerDidAuthor body createdAt url diffHunk pullRequestReview { commit { oid } } } }
    } }
    reviews(first: 100) { pageInfo { hasNextPage } nodes { id viewerDidAuthor state body submittedAt url commit { oid } } }
    comments(first: 100) { pageInfo { hasNextPage } nodes { id viewerDidAuthor body createdAt url } }
    commits(last: 100) { nodes { commit { oid committedDate } } }
  } }
}`

interface Page<T> { pageInfo?: { hasNextPage?: boolean }; nodes: T[] }
interface RawComment { id: string; viewerDidAuthor: boolean; body: string; createdAt: string; url: string; diffHunk?: string; pullRequestReview?: { commit?: { oid: string } | null } | null }
interface RawReview { id: string; viewerDidAuthor: boolean; state: string; body: string; submittedAt: string | null; url: string; commit?: { oid: string } | null }
interface RawThread { path: string; isResolved: boolean; resolvedBy?: { login: string } | null; comments: Page<RawComment> }
interface RawFeedback {
  reviewThreads: Page<RawThread>
  reviews: Page<RawReview>
  comments: Page<RawComment>
  commits: { nodes: Array<{ commit: { oid: string; committedDate: string } }> }
}

const time = (at: string) => Date.parse(at) || 0

function toFeedback(raw: RawFeedback, login: string): ReviewFeedback {
  const reviews = raw.reviews.nodes.filter(r => r.viewerDidAuthor)
  const sent = reviews.filter((r): r is RawReview & { submittedAt: string } => r.state !== 'PENDING' && !!r.submittedAt)
  // an approval settles everything written up to it
  const approvedAt = Math.max(0, ...sent.filter(r => r.state === 'APPROVED').map(r => time(r.submittedAt)))
  const commitAt = (at: string) => raw.commits.nodes.filter(c => time(c.commit.committedDate) <= time(at)).at(-1)?.commit.oid ?? null

  const requests: ReviewRequest[] = [
    // a thread is one request: everything the person wrote in it, never what others answered
    ...raw.reviewThreads.nodes.flatMap((t): ReviewRequest[] => {
      const mine = t.comments.nodes.filter(c => c.viewerDidAuthor && time(c.createdAt) > approvedAt)
      if (!mine.length) return []
      return [{
        id: mine[0].id, text: mine.map(c => c.body).join('\n\n'), url: mine[0].url, startedAt: mine[0].createdAt, at: mine[mine.length - 1].createdAt, path: t.path, hunk: mine[0].diffHunk,
        commit: mine[0].pullRequestReview?.commit?.oid ?? null, settled: t.isResolved && t.resolvedBy?.login === login,
      }]
    }),
    ...sent.filter(r => r.state !== 'DISMISSED' && r.body.trim() && time(r.submittedAt) > approvedAt)
      .map(r => ({ id: r.id, text: r.body, url: r.url, startedAt: r.submittedAt, at: r.submittedAt, commit: r.commit?.oid ?? null, settled: false })),
    ...raw.comments.nodes.filter(c => c.viewerDidAuthor && time(c.createdAt) > approvedAt)
      .map(c => ({ id: c.id, text: c.body, url: c.url, startedAt: c.createdAt, at: c.createdAt, commit: commitAt(c.createdAt), settled: false })),
  ].sort((a, b) => time(a.at) - time(b.at))

  // replies and review comments all belong to a review, which knows its commit
  const lastReview = sent.sort((a, b) => time(a.submittedAt) - time(b.submittedAt)).at(-1)
  const last = requests.at(-1)
  const seenCommit = lastReview && (!last || time(lastReview.submittedAt) >= time(last.at)) ? lastReview.commit?.oid ?? null : last?.commit ?? null
  return { requests, seenCommit, draft: reviews.some(r => r.state === 'PENDING') }
}

export async function readFeedback(run: Runner, cwd: string, pr: FoundPullRequest): Promise<Read<ReviewFeedback>> {
  const [owner, name] = repoOf(pr).split('/')
  const result = await run('gh', ['api', 'graphql', '-f', `owner=${owner}`, '-f', `name=${name}`, '-F', `number=${pr.number}`, '-f', `query=${FEEDBACK_QUERY}`], cwd)
  if (result.code !== 0) return { ok: false, error: ghFailureReason(result) }
  try {
    const { data } = JSON.parse(result.stdout) as { data: { viewer: { login: string }; repository: { pullRequest: RawFeedback } } }
    const raw = data.repository.pullRequest
    const pages = [raw.reviewThreads, raw.reviews, raw.comments, ...raw.reviewThreads.nodes.map(t => t.comments)]
    // a comment left unread could be one that was not addressed
    if (pages.some(p => p.pageInfo?.hasNextPage)) return { ok: false, error: 'this pull request has more comments than Orky can check' }
    return { ok: true, value: toFeedback(raw, data.viewer.login) }
  } catch {
    return { ok: false, error: 'gh returned unexpected output' }
  }
}

const MAX_CODE = 300_000
const MAX_FILE = 60_000
const MAX_FILES = 15
const COMPARE_FILES = 300

export interface ReviewChanges {
  patches: Array<{ path: string; patch: string }>
  // the commented files as they are now
  files: Array<{ path: string; text: string }>
  // what the agent is told it cannot see
  hidden: string[]
}

// what changed from a commit to the pull request's latest, and the commented files as they are now
export async function readChanges(run: Runner, cwd: string, pr: FoundPullRequest, from: string, paths: string[]): Promise<Read<ReviewChanges>> {
  const repo = repoOf(pr)
  const result = await run('gh', ['api', `repos/${repo}/compare/${from}...${pr.headRefOid}`, '--jq', '[.files[] | {path: .filename, patch, status}]'], cwd)
  if (result.code !== 0) return { ok: false, error: ghFailureReason(result) }
  let listed: Array<{ path: string; patch: string | null; status: string }>
  try {
    listed = JSON.parse(result.stdout) as typeof listed
  } catch {
    return { ok: false, error: 'gh returned unexpected output' }
  }
  const changes: ReviewChanges = { patches: [], files: [], hidden: listed.length >= COMPARE_FILES ? ['more files than GitHub lists'] : [] }
  let left = MAX_CODE
  const wanted = [...new Set(paths)]
  // the commented files first, so a large change hides the others
  for (const f of listed.sort((a, b) => Number(wanted.includes(b.path)) - Number(wanted.includes(a.path)))) {
    if (f.patch === null || f.patch.length > left) { changes.hidden.push(f.path); continue }
    left -= f.patch.length
    changes.patches.push({ path: `${f.path} (${f.status})`, patch: f.patch })
  }
  const contents = await Promise.all(wanted.slice(0, MAX_FILES).map(async path => ({
    path,
    result: await run('gh', ['api', '-H', 'Accept: application/vnd.github.raw+json', `repos/${repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${pr.headRefOid}`], cwd),
  })))
  for (const { path, result: file } of contents) {
    if (file.code === 0 && file.stdout.length <= MAX_FILE) changes.files.push({ path, text: file.stdout })
    else changes.hidden.push(`${path} as it is now`)
  }
  changes.hidden.push(...wanted.slice(MAX_FILES).map(path => `${path} as it is now`))
  return { ok: true, value: changes }
}
