/** Valid account/project name: starts with alphanumeric, then alphanumeric/hyphen/underscore, max 64 chars */
export const ACCOUNT_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/

/** Valid harness name: lowercase alphanumeric, then alphanumeric/hyphen/underscore, max 32 chars */
export const HARNESS_NAME_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/

/** Valid provider name: lowercase alphanumeric, then alphanumeric/hyphen/underscore/dot, max 64 chars */
export const PROVIDER_NAME_RE = /^[a-z0-9][a-z0-9_.-]{0,63}$/

/** Valid model name: alphanumeric, then alphanumeric/hyphen/underscore/dot/colon/slash, max 128 chars */
/** A Claude Code tool prefix for every tool of one MCP server: mcp__ then the server name with other characters as _ */
export const MCP_TOOL_PREFIX_RE = /^mcp__[A-Za-z0-9_-]{1,120}$/
export const MAX_DISABLED_MCPS = 64

export const MODEL_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,127}$/

export interface CWProject {
  path: string
  account: string
  type: string
  harness?: string
  registered: string
}

export interface CWSession {
  project: string
  task?: string
  pr?: string
  type: 'task' | 'review' | 'general' | 'create' | 'loop' | 'login'
  account: string
  harness?: string
  harness_session_id?: string
  provider?: string
  workflow?: string
  model?: string
  worktree: string
  base_branch?: string
  // the branch Orky asked a new task to start from (`--base`); only on a session CW has not written yet
  startBase?: string
  notes: string
  source?: string
  source_url?: string
  loop_prompt?: string
  loop_interval?: string
  status: 'active' | 'done'
  created: string
  last_opened: string
  opens: number
  closed?: string
  sessionDir?: string
  skipPermissions?: boolean
  // Forge's own: MCP tool prefixes (mcp__<server>) a Claude Code session starts without, kept in forge.json beside session.json
  disabledMcps?: string[]
  // Forge's own, general sessions only: the first prompt, to tell several apart, and the Claude Code transcript
  // whose conversation a relaunch resumes (harness_session_id holds its id)
  firstPrompt?: string
  transcriptPath?: string
}

export interface CWConfig {
  default_account: string
  skip_permissions: boolean
  tools?: {
    tracker?: string
    docs?: string
    chat?: string
    repo?: string
  }
}

export type HarnessStatus = 'connected' | 'not_logged_in' | 'not_installed' | 'local' | 'error'
export type ProviderKind = 'native' | 'api' | 'local'

export interface CWDoctorHarness {
  name: string
  installed: boolean
  path: string | null
  version: string | null
  source: 'builtin' | 'user'
}

export interface CWLocalDetail {
  endpoint: string
  reachable: boolean
  model_pulled: boolean
}

export interface CWDoctorCell {
  harness: string
  status: HarnessStatus
  detail: null | string | CWLocalDetail
  config_env: string
  config_dir: string
  provider: string
  provider_kind: ProviderKind
  model: string | null
  unofficial: boolean
  has_api_key: boolean
}

export interface CWDoctorAccount {
  name: string
  root: string
  layout: 'split' | 'legacy' | 'none'
  default_harness: string
  harnesses: CWDoctorCell[]
}

export interface CWDoctorFinding {
  code: string
  message: string
  count?: number
}

export interface CWDoctor {
  schema: 1
  cw_version: string
  cw_home: string
  generated: string
  harnesses: CWDoctorHarness[]
  accounts: CWDoctorAccount[]
  issues: CWDoctorFinding[]
  warnings: CWDoctorFinding[]
}

export interface StackDetection {
  hasPackageJson: boolean
  hasTests: boolean
  hasTailwind: boolean
  hasShadcn: boolean
  hasTokens: boolean
  hasFigmaConfig: boolean
  hasPlaywright: boolean
  hasDockerfile: boolean
  framework: string | null
  testRunner: string | null
}

export type SkillScope = 'global' | 'account' | 'project'

export interface SkillEntry {
  name: string
  dirName: string
  scope: SkillScope
  scopeRef: string
  description: string
  domain?: string
  triggers?: string
  hasReferences: boolean
}

export interface SkillDetail {
  name: string
  scope: SkillScope
  scopeRef: string
  frontmatter: Record<string, unknown>
  body: string
  references: { name: string; content: string }[]
}

export interface ExploreResult {
  name: string
  slug: string
  skillId: string
  installs: number
  source: 'skills.sh'
  url: string
  repo: string
}

export interface PluginInstall {
  scope: 'global' | 'account'
  scopeRef: string
  version: string
  enabled: boolean
  installPath: string
  lastUpdated?: string
  latest?: string   // the version the account's marketplace clone lists, when it says
  update: boolean   // latest is newer than version
}

export type PluginTarget = Pick<PluginInstall, 'scope' | 'scopeRef'>

export interface PluginSkill {
  name: string
  description: string
  path: string
  // what a session types to run it, /plugin:skill; absent when the skill is not for the person to call
  command?: string
  argumentHint?: string
}

export interface PluginCommand {
  // what a session types, /kioku-evolve
  name: string
  description: string
  argumentHint?: string
}

export interface PluginEntry {
  id: string
  name: string
  marketplace: string
  description: string
  repo?: string
  installs: PluginInstall[]
  skills: PluginSkill[]
  // the slash commands in its commands/ folder
  commands: PluginCommand[]
  project?: string
  contributing: boolean
  projectSkills: string[]
}

export interface MarketplacePlugin {
  id: string
  name: string
  description: string
  category?: string
}

export interface MarketplaceEntry {
  name: string
  source: string
  scopes: PluginTarget[]
  plugins: MarketplacePlugin[]
}

// a plugin the search found: listed by a catalog this machine knows, or read from GitHub
export interface FoundPlugin {
  id: string
  name: string
  description: string
  category?: string
  marketplace: string
  // what `claude plugin marketplace add` takes to reach it: owner/repo, a URL or a path
  source: string
  known: boolean
}

export interface PluginSearch {
  query: 'all' | 'id' | 'repo' | 'source' | 'name'
  repo?: string
  plugins: FoundPlugin[]
  note?: string
}

export type ChecksSummary = 'passing' | 'failing' | 'pending' | 'none'

// whether GitHub lets an open pull request merge now; blocked: no conflicts, but its rules, a draft or a review stop it
export type MergeReadiness = 'ready' | 'conflicts' | 'behind' | 'blocked' | 'checking'

export type MergeMethod = 'merge' | 'squash' | 'rebase'

export type PullRequestInfo =
  | {
      status: 'found'
      number: number
      title: string
      author: string | null
      url: string
      state: 'OPEN' | 'MERGED' | 'CLOSED'
      isDraft: boolean
      baseRefName: string
      headRefOid: string
      checks: ChecksSummary
      review: 'APPROVED' | 'CHANGES_REQUESTED' | 'REVIEW_REQUIRED' | null
      // null once it is not open
      merge: MergeReadiness | null
      // a review's open pull request only: whether the person opened it, and whether they approved its latest commit or an earlier one
      viewer?: { author: boolean; approval: 'latest' | 'earlier' | null }
    }
  | { status: 'none' }
  | { status: 'unavailable'; reason: string }

export type FoundPullRequest = Extract<PullRequestInfo, { status: 'found' }>

export interface AutoApproveVerdict {
  id: string
  text: string
  url: string
  verdict: 'done' | 'not_done' | 'unsure' | 'nothing_asked'
  why: string
}

// a review's "Approve when my changes are in"; it turns itself off once it approves
export interface AutoApproveView {
  on: boolean
  state: 'off' | 'waiting' | 'checking' | 'missing' | 'approved' | 'error'
  detail: string
  at: string
  head: string | null
  verdicts: AutoApproveVerdict[]
}

export type CloseWarning = 'uncommitted' | 'unpushed' | 'pr-open' | 'state-unknown'

export interface DiffStat { files: number; insertions: number; deletions: number }

export type GitHubLink =
  | { url: string; label: 'View PR on GitHub' | 'View on GitHub' }
  | { url: null; reason: string }
  | null

export interface TaskReviewState {
  workspace: 'ready' | 'missing' | 'none'
  branch: string | null
  base: string | null
  uncommitted: number
  commits: number | null
  upstream: string | null
  unpushed: number | null
  diff: DiffStat | null
  pr: PullRequestInfo
  // every pull request of the branch, the main one included; a review's own pull request
  prs: FoundPullRequest[]
  github: GitHubLink
  closeWarnings: CloseWarning[]
}

export type UsageState = 'ok' | 'expired' | 'not_connected' | 'error'

export type UsageSeverity = 'normal' | 'warning' | 'critical'

export interface UsageWindow {
  label: string
  percent: number
  resetsAt: string | null
  severity: UsageSeverity
  scope: string | null
}

export interface AccountUsage {
  account: string
  harness: string
  state: UsageState
  windows: UsageWindow[]
  detail: string | null
  stale: boolean
}
