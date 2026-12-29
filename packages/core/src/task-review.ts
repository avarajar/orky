import { execFile } from 'node:child_process'
import { lstatSync } from 'node:fs'
import { join } from 'node:path'
import type { ChecksSummary, CloseWarning, CWSession, DiffStat, FoundPullRequest, GitHubLink, MergeReadiness, PullRequestInfo, TaskReviewState } from './cw-types.js'

export interface GitHubRepo { owner: string; repo: string }

const GITHUB_REMOTE_RE = /^(?:git@github\.com:|ssh:\/\/git@github\.com\/|https:\/\/github\.com\/)([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/

export function parseGitHubRemote(url: string): GitHubRepo | null {
  const match = GITHUB_REMOTE_RE.exec(url.trim())
  return match ? { owner: match[1], repo: match[2] } : null
}

const FAILED_CONCLUSIONS = new Set(['FAILURE', 'CANCELLED', 'TIMED_OUT', 'ACTION_REQUIRED', 'STARTUP_FAILURE'])
const FAILED_STATES = new Set(['FAILURE', 'ERROR'])
const PENDING_STATES = new Set(['PENDING', 'EXPECTED'])

interface RollupEntry { __typename?: string; status?: string; conclusion?: string; state?: string }

export function summarizeChecks(rollup: unknown): ChecksSummary {
  if (!Array.isArray(rollup) || rollup.length === 0) return 'none'
  const entries = rollup as RollupEntry[]
  const isStatusContext = (e: RollupEntry) => e.__typename === 'StatusContext' || (e.state !== undefined && e.status === undefined)
  if (entries.some(e => isStatusContext(e) ? FAILED_STATES.has(e.state ?? '') : FAILED_CONCLUSIONS.has(e.conclusion ?? ''))) return 'failing'
  if (entries.some(e => isStatusContext(e) ? PENDING_STATES.has(e.state ?? '') : e.status !== 'COMPLETED')) return 'pending'
  return 'passing'
}

export function parseShortstat(text: string): DiffStat {
  const num = (re: RegExp) => Number(re.exec(text)?.[1] ?? 0)
  return {
    files: num(/(\d+) files? changed/),
    insertions: num(/(\d+) insertions?\(\+\)/),
    deletions: num(/(\d+) deletions?\(-\)/),
  }
}

export interface LinkInput {
  repo: GitHubRepo | null
  kind: 'task' | 'review'
  prNumber?: string
  pr: PullRequestInfo
  branch: string | null
  base: string | null
  upstream: string | null
  commits: number | null
  uncommitted: number
}

export function githubLink(input: LinkInput): GitHubLink {
  const { repo, kind, pr } = input
  if (!repo) return null
  const repoUrl = `https://github.com/${repo.owner}/${repo.repo}`
  if (pr.status === 'found') {
    return { url: kind === 'review' ? pr.url : `${pr.url}/files`, label: 'View PR on GitHub' }
  }
  if (kind === 'review') {
    return input.prNumber ? { url: `${repoUrl}/pull/${encodeURIComponent(input.prNumber)}`, label: 'View PR on GitHub' } : null
  }
  if (input.upstream && input.branch) {
    const branch = encodeURIComponent(input.branch)
    if (input.base) {
      const baseName = encodeURIComponent(input.base.replace(/^origin\//, ''))
      return { url: `${repoUrl}/compare/${baseName}...${branch}`, label: 'View on GitHub' }
    }
    return { url: `${repoUrl}/tree/${branch}`, label: 'View on GitHub' }
  }
  if ((input.commits ?? 0) > 0 || input.uncommitted > 0) return { url: null, reason: 'Push the branch first' }
  return null
}

export interface WarningInput {
  workspace: TaskReviewState['workspace']
  uncommitted: number
  commits: number | null
  base: string | null
  unpushed: number | null
  pr: PullRequestInfo
  gitFailed: boolean
}

export function closeWarningsFor(input: WarningInput): CloseWarning[] {
  if (input.workspace !== 'ready') return []
  if (input.gitFailed) return ['state-unknown']
  const warnings: CloseWarning[] = []
  if (input.uncommitted > 0) warnings.push('uncommitted')
  const unpushed = input.unpushed !== null ? input.unpushed > 0 : (input.commits ?? 0) > 0
  if (unpushed) warnings.push('unpushed')
  if (input.pr.status === 'found' && input.pr.state === 'OPEN') warnings.push('pr-open')
  if (input.base === null && input.unpushed === null) warnings.push('state-unknown')
  return warnings
}

export interface RunResult { code: number; stdout: string; stderr: string }
// input, when given, goes to the command's standard input
export type Runner = (bin: string, args: string[], cwd: string, input?: string) => Promise<RunResult>

const COMMAND_TIMEOUT_MS = 10_000

// env replaces the inherited environment, e.g. for tests that must not see the developer's git config
export function createRunner(env?: NodeJS.ProcessEnv, timeoutMs = COMMAND_TIMEOUT_MS): Runner {
  return (bin, args, cwd, input) => new Promise((resolve) => {
    const child = execFile(bin, args, { cwd, env, timeout: timeoutMs, maxBuffer: 5 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (!err) return resolve({ code: 0, stdout: String(stdout), stderr: String(stderr) })
      const { code } = err as NodeJS.ErrnoException & { code?: number | string }
      if (code === 'ENOENT') return resolve({ code: 127, stdout: '', stderr: 'ENOENT' })
      resolve({ code: typeof code === 'number' ? code : 1, stdout: String(stdout), stderr: String(stderr) || err.message })
    })
    if (input !== undefined) {
      child.stdin?.on('error', () => {})
      child.stdin?.end(input)
    }
  })
}

export const runCommand: Runner = createRunner()

export class GitReadError extends Error {}

export interface GitSnapshot {
  branch: string | null
  uncommitted: number
  upstream: string | null
  unpushed: number | null
  repo: GitHubRepo | null
}

const lines = (text: string) => text.split('\n').filter(line => line.length > 0)

// CW links these from the project into every worktree; a `.claude/` ignore pattern does not match a symlink
const CW_LINKED_FILES = new Set(['.claude', '.env', 'TASK_NOTES.md', 'SHARED_CONTEXT.md'])

function isCwLink(worktree: string, porcelainLine: string): boolean {
  if (!porcelainLine.startsWith('?? ')) return false
  const path = porcelainLine.slice(3)
  if (!CW_LINKED_FILES.has(path)) return false
  try {
    return lstatSync(join(worktree, path)).isSymbolicLink()
  } catch {
    return false
  }
}

export async function readGitSnapshot(run: Runner, worktree: string): Promise<GitSnapshot> {
  const head = await run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], worktree)
  if (head.code !== 0) throw new GitReadError(head.stderr.trim() || 'git rev-parse failed')
  const status = await run('git', ['status', '--porcelain', '--untracked-files=all'], worktree)
  if (status.code !== 0) throw new GitReadError(status.stderr.trim() || 'git status failed')

  const branchName = head.stdout.trim()
  const branch = branchName === 'HEAD' ? null : branchName
  // only origin/<branch> counts: CW branches from origin/main, which makes @{u} point there
  let upstream: string | null = null
  let unpushed: number | null = null
  if (branch) {
    const remoteRef = `refs/remotes/origin/${branch}`
    const verify = await run('git', ['rev-parse', '--verify', '--quiet', remoteRef], worktree)
    if (verify.code === 0) {
      upstream = `origin/${branch}`
      const count = await run('git', ['rev-list', '--count', `${remoteRef}..HEAD`], worktree)
      unpushed = count.code === 0 ? Number(count.stdout.trim()) : null
    }
  }
  const remote = await run('git', ['remote', 'get-url', 'origin'], worktree)

  return {
    branch,
    uncommitted: lines(status.stdout).filter(line => !isCwLink(worktree, line)).length,
    upstream,
    unpushed,
    repo: remote.code === 0 ? parseGitHubRemote(remote.stdout) : null,
  }
}

export async function resolveBase(run: Runner, cwd: string, candidates: Array<string | null | undefined>): Promise<string | null> {
  for (const candidate of candidates) {
    if (!candidate) continue
    let ref = candidate
    if (candidate === 'origin/HEAD') {
      const head = await run('git', ['symbolic-ref', '--quiet', 'refs/remotes/origin/HEAD'], cwd)
      if (head.code !== 0) continue
      ref = head.stdout.trim().replace(/^refs\/remotes\//, '')
    }
    const verify = await run('git', ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], cwd)
    if (verify.code === 0) return ref
  }
  return null
}

export async function readBaseCounts(run: Runner, cwd: string, base: string | null): Promise<{ commits: number | null; diff: DiffStat | null }> {
  if (!base) return { commits: null, diff: null }
  const count = await run('git', ['rev-list', '--count', `${base}..HEAD`], cwd)
  const stat = await run('git', ['diff', '--shortstat', base], cwd)
  return {
    commits: count.code === 0 ? Number(count.stdout.trim()) : null,
    diff: stat.code === 0 ? parseShortstat(stat.stdout) : null,
  }
}

const PR_FIELDS = 'number,title,author,state,url,isDraft,baseRefName,headRefOid,reviewDecision,statusCheckRollup,mergeable,mergeStateStatus'
const PR_STATES = new Set(['OPEN', 'MERGED', 'CLOSED'])
const REVIEW_DECISIONS = new Set(['APPROVED', 'CHANGES_REQUESTED', 'REVIEW_REQUIRED'])

interface RawPullRequest {
  number: number
  title?: unknown
  author?: { login?: unknown } | null
  state: string
  url: string
  isDraft: boolean
  baseRefName: string
  headRefOid: string
  reviewDecision: string
  statusCheckRollup: unknown
  mergeable?: string
  mergeStateStatus?: string
}

const MERGEABLE_NOW = new Set(['CLEAN', 'HAS_HOOKS'])

export function mergeReadiness(raw: Pick<RawPullRequest, 'state' | 'isDraft' | 'reviewDecision' | 'mergeable' | 'mergeStateStatus'>): MergeReadiness | null {
  if (raw.state !== 'OPEN') return null
  if (raw.mergeable === 'CONFLICTING' || raw.mergeStateStatus === 'DIRTY') return 'conflicts'
  // GitHub works it out after each push, so it can be unknown for a moment
  if (raw.mergeable !== 'MERGEABLE' || !raw.mergeStateStatus || raw.mergeStateStatus === 'UNKNOWN') return 'checking'
  if (raw.isDraft || raw.reviewDecision === 'CHANGES_REQUESTED') return 'blocked'
  if (raw.mergeStateStatus === 'BEHIND') return 'behind'
  return MERGEABLE_NOW.has(raw.mergeStateStatus) ? 'ready' : 'blocked'
}

function toPullRequestInfo(raw: RawPullRequest): FoundPullRequest {
  return {
    status: 'found',
    number: raw.number,
    title: typeof raw.title === 'string' ? raw.title : '',
    author: typeof raw.author?.login === 'string' ? raw.author.login : null,
    url: raw.url,
    state: (PR_STATES.has(raw.state) ? raw.state : 'CLOSED') as 'OPEN' | 'MERGED' | 'CLOSED',
    isDraft: Boolean(raw.isDraft),
    baseRefName: raw.baseRefName,
    headRefOid: typeof raw.headRefOid === 'string' ? raw.headRefOid : '',
    checks: summarizeChecks(raw.statusCheckRollup),
    review: REVIEW_DECISIONS.has(raw.reviewDecision)
      ? raw.reviewDecision as 'APPROVED' | 'CHANGES_REQUESTED' | 'REVIEW_REQUIRED'
      : null,
    merge: mergeReadiness(raw),
  }
}

export function ghFailureReason(result: RunResult): string {
  if (result.code === 127 && result.stderr === 'ENOENT') return 'gh is not installed'
  return result.stderr.split('\n').map(line => line.trim()).find(line => line.length > 0) ?? 'gh failed'
}

const ghUnavailable = (result: RunResult): PullRequestInfo => ({ status: 'unavailable', reason: ghFailureReason(result) })

const UNEXPECTED: PullRequestInfo = { status: 'unavailable', reason: 'gh returned unexpected output' }

const MAX_BRANCH_PRS = 20

async function listPullRequests(run: Runner, cwd: string, filter: string[]): Promise<FoundPullRequest[] | PullRequestInfo> {
  const result = await run('gh', ['pr', 'list', ...filter, '--state', 'all', '--limit', String(MAX_BRANCH_PRS), '--json', PR_FIELDS], cwd)
  if (result.code !== 0) return ghUnavailable(result)
  try {
    const list = JSON.parse(result.stdout) as RawPullRequest[]
    return Array.isArray(list) ? list.filter(raw => typeof raw?.number === 'number').map(toPullRequestInfo) : UNEXPECTED
  } catch {
    return UNEXPECTED
  }
}

// every pull request opened from the branch, newest first, in any state
export const readPullRequestsForBranch = (run: Runner, cwd: string, branch: string): Promise<FoundPullRequest[] | PullRequestInfo> =>
  listPullRequests(run, cwd, ['--head', branch])

// every pull request that contains the commit, whatever branch it was opened from (merge/<task>-to-dev and the like)
export const readPullRequestsWithCommit = (run: Runner, cwd: string, sha: string): Promise<FoundPullRequest[] | PullRequestInfo> =>
  listPullRequests(run, cwd, ['--search', sha])

// the one a task is about: the newest open pull request, else the newest
export const mainPullRequest = (prs: FoundPullRequest[]): PullRequestInfo =>
  prs.find(p => p.state === 'OPEN') ?? prs[0] ?? { status: 'none' }

export async function readPullRequestByNumber(run: Runner, cwd: string, number: string): Promise<PullRequestInfo> {
  const result = await run('gh', ['pr', 'view', number, '--json', PR_FIELDS], cwd)
  if (result.code !== 0) return ghUnavailable(result)
  try {
    const raw = JSON.parse(result.stdout) as RawPullRequest
    return typeof raw?.number === 'number' ? toPullRequestInfo(raw) : UNEXPECTED
  } catch {
    return UNEXPECTED
  }
}

const VIEWER_QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) { pullRequest(number: $number) {
    viewerDidAuthor
    latestOpinionatedReviews(first: 100) { nodes { viewerDidAuthor state commit { oid } } }
  } }
}`

interface RawViewer {
  viewerDidAuthor: boolean
  latestOpinionatedReviews?: { nodes?: Array<{ viewerDidAuthor: boolean; state: string; commit?: { oid?: string } | null }> } | null
}

// where the person stands on an open pull request; left out when GitHub does not say
async function withViewer(run: Runner, cwd: string, repo: GitHubRepo, pr: FoundPullRequest): Promise<FoundPullRequest> {
  const result = await run('gh', ['api', 'graphql', '-f', `owner=${repo.owner}`, '-f', `name=${repo.repo}`, '-F', `number=${pr.number}`, '-f', `query=${VIEWER_QUERY}`], cwd)
  if (result.code !== 0) return pr
  try {
    const raw = (JSON.parse(result.stdout) as { data?: { repository?: { pullRequest?: RawViewer | null } | null } }).data?.repository?.pullRequest
    if (!raw) return pr
    const mine = (raw.latestOpinionatedReviews?.nodes ?? []).find(r => r.viewerDidAuthor && r.state === 'APPROVED')
    const approval = !mine ? null : mine.commit?.oid === pr.headRefOid ? 'latest' : 'earlier'
    return { ...pr, viewer: { author: raw.viewerDidAuthor === true, approval } }
  } catch {
    return pr
  }
}

export interface ReviewDeps {
  run: Runner
  limitGh: <T>(fn: () => Promise<T>) => Promise<T>
  exists: (path: string) => boolean
}

const NOT_GITHUB: PullRequestInfo = { status: 'unavailable', reason: 'origin is not a GitHub repository' }

function idleState(workspace: TaskReviewState['workspace']): TaskReviewState {
  return {
    workspace, branch: null, base: null, uncommitted: 0, commits: null, upstream: null, unpushed: null,
    diff: null, pr: { status: 'none' }, prs: [], github: null, closeWarnings: [],
  }
}

async function buildReviewSessionState(session: CWSession, projectPath: string | null, deps: ReviewDeps): Promise<TaskReviewState> {
  if (!projectPath || !deps.exists(projectPath)) return idleState('none')
  const remote = await deps.run('git', ['remote', 'get-url', 'origin'], projectPath)
  const repo = remote.code === 0 ? parseGitHubRemote(remote.stdout) : null
  // CW also stores Linear IDs here; only a number names a pull request
  const prNumber = session.pr && /^\d+$/.test(session.pr) ? session.pr : undefined
  const pr: PullRequestInfo = !prNumber ? { status: 'none' }
    : !repo ? NOT_GITHUB
    : await deps.limitGh(async () => {
      const found = await readPullRequestByNumber(deps.run, projectPath, prNumber)
      return found.status === 'found' && found.state === 'OPEN' ? withViewer(deps.run, projectPath, repo, found) : found
    })
  const github = githubLink({ repo, kind: 'review', prNumber, pr, branch: null, base: null, upstream: null, commits: null, uncommitted: 0 })
  return { ...idleState('none'), pr, prs: pr.status === 'found' ? [pr] : [], github }
}

const OBJECT_ID_RE = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/

async function isAncestor(run: Runner, cwd: string, ancestor: string, descendant: string): Promise<boolean> {
  return (await run('git', ['merge-base', '--is-ancestor', ancestor, descendant], cwd)).code === 0
}

async function hasCommit(run: Runner, cwd: string, oid: string): Promise<boolean> {
  return OBJECT_ID_RE.test(oid) && (await run('git', ['cat-file', '-e', `${oid}^{commit}`], cwd)).code === 0
}

// HEAD when it is the task's own, not a commit its base already has (then every pull request after it would match)
async function ownCommit(run: Runner, cwd: string, baseBranch: string | undefined): Promise<string | null> {
  const head = await run('git', ['rev-parse', 'HEAD'], cwd)
  const sha = head.stdout.trim()
  if (head.code !== 0 || !OBJECT_ID_RE.test(sha)) return null
  const base = await resolveBase(run, cwd, [baseBranch, 'origin/HEAD', 'origin/main'])
  if (!base || await isAncestor(run, cwd, sha, base)) return null
  return sha
}

export async function buildTaskReviewState(session: CWSession, projectPath: string | null, deps: ReviewDeps): Promise<TaskReviewState> {
  if (session.type === 'review') return buildReviewSessionState(session, projectPath, deps)
  if (session.type !== 'task') return idleState('none')
  const worktree = session.worktree
  if (!worktree || !deps.exists(worktree)) return idleState('missing')

  let snapshot: GitSnapshot
  try {
    snapshot = await readGitSnapshot(deps.run, worktree)
  } catch {
    return { ...idleState('ready'), pr: { status: 'unavailable', reason: 'Could not read git state' }, closeWarnings: ['state-unknown'] }
  }

  const { branch, repo, uncommitted, upstream } = snapshot
  let { unpushed } = snapshot
  const byBranch = !repo ? NOT_GITHUB
    : branch ? await deps.limitGh(() => readPullRequestsForBranch(deps.run, worktree, branch))
    : []
  // some teams open their pull requests from other branches (merge/<task>-to-dev), so ask for the ones holding the task's own commit too
  const own = repo && Array.isArray(byBranch) ? await ownCommit(deps.run, worktree, session.base_branch) : null
  const byCommit = own ? await deps.limitGh(() => readPullRequestsWithCommit(deps.run, worktree, own)) : []
  const listed = !Array.isArray(byBranch) ? byBranch
    : [...byBranch, ...(Array.isArray(byCommit) ? byCommit.filter(c => !byBranch.some(b => b.number === c.number)) : [])]
      .sort((a, b) => b.number - a.number)
  const foundByCommit = new Set(Array.isArray(byCommit) ? byCommit.map(c => c.number) : [])
  // a branch name can be reused, so a pull request only belongs to this task when its head shares HEAD's history
  const relation = new Map<string, Promise<'contains' | 'behind' | 'other'>>()
  const relate = (oid: string) => {
    let known = relation.get(oid)
    if (!known) {
      known = (async () => !OBJECT_ID_RE.test(oid) ? 'other'
        : await isAncestor(deps.run, worktree, 'HEAD', oid) ? 'contains'
        : await isAncestor(deps.run, worktree, oid, 'HEAD') ? 'behind' : 'other')()
      relation.set(oid, known)
    }
    return known
  }
  // a pull request closed without merging is left out
  const candidates = Array.isArray(listed) ? listed.filter(c => c.state !== 'CLOSED') : []
  // GitHub says those found by commit hold HEAD; only a head we have and know to be unrelated overrules it
  const relations = await Promise.all(candidates.map(async c => {
    const known = await relate(c.headRefOid)
    if (known !== 'other' || !foundByCommit.has(c.number)) return known
    return await hasCommit(deps.run, worktree, c.headRefOid) ? 'other' : 'contains'
  }))
  const prs = candidates.filter((_, i) => relations[i] !== 'other')
  // everything up to HEAD is on GitHub, even when the branch was deleted after a merge
  if (relations.includes('contains')) unpushed = 0
  const pr = Array.isArray(listed) ? mainPullRequest(prs) : listed
  const base = await resolveBase(deps.run, worktree, [
    pr.status === 'found' ? `origin/${pr.baseRefName}` : null,
    session.base_branch,
    'origin/HEAD',
    'origin/main',
  ])
  const { commits, diff } = await readBaseCounts(deps.run, worktree, base)

  return {
    workspace: 'ready', branch, base, uncommitted, commits, upstream, unpushed, diff, pr, prs,
    github: githubLink({ repo, kind: 'task', pr, branch, base, upstream, commits, uncommitted }),
    closeWarnings: closeWarningsFor({ workspace: 'ready', uncommitted, commits, base, unpushed, pr, gitFailed: false }),
  }
}

export type ReviewStates = {
  get(key: string, session: CWSession, projectPath: string | null, fresh?: boolean): Promise<TaskReviewState>
  forget(key: string): void
}

// each session's review state, built at most once per ttl and shared by every reader
export function createReviewStates(deps: ReviewDeps, ttlMs = 30_000): ReviewStates {
  const cache = new Map<string, { at: number; value: Promise<TaskReviewState> }>()
  return {
    get(key, session, projectPath, fresh = false) {
      const cached = cache.get(key)
      if (!fresh && cached && Date.now() - cached.at < ttlMs) return cached.value
      const value = buildTaskReviewState(session, projectPath, deps)
      cache.set(key, { at: Date.now(), value })
      value.catch(() => cache.delete(key))
      return value
    },
    forget: (key) => { cache.delete(key) },
  }
}

export function createLimiter(max: number): <T>(fn: () => Promise<T>) => Promise<T> {
  let active = 0
  const waiting: Array<() => void> = []
  // a finishing task hands its slot straight to the next waiter, so a new caller can never slip in between
  return async <T>(fn: () => Promise<T>): Promise<T> => {
    if (active >= max) await new Promise<void>(resolve => waiting.push(resolve))
    else active++
    try {
      return await fn()
    } finally {
      const next = waiting.shift()
      if (next) next()
      else active--
    }
  }
}
