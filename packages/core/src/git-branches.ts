import type { Runner } from './task-review.js'

// The branch a cw work task starts from: origin's branches, read from the project's clone, suggested while typing.

export interface RemoteBranch { name: string; at: number }

const SEARCH_MAX = 20

// a git branch name Orky passes on as `--base origin/<name>`; nothing a shell or git would read as more than a name
export function checkBaseName(value: string): string | null {
  const name = value.trim().replace(/^origin\//, '')
  if (!name || name.length > 200 || name.startsWith('-') || name.startsWith('/') || name.endsWith('/') || name.endsWith('.lock')) return null
  if (name.includes('..') || name.includes('//') || !/^[A-Za-z0-9._/-]+$/.test(name)) return null
  return `origin/${name}`
}

export async function readRemoteBranches(run: Runner, cwd: string): Promise<RemoteBranch[]> {
  const result = await run('git', ['for-each-ref', '--sort=-committerdate', '--format=%(refname:short)%09%(committerdate:unix)', 'refs/remotes/origin'], cwd)
  if (result.code !== 0) return []
  const branches: RemoteBranch[] = []
  for (const line of result.stdout.split('\n')) {
    const [ref, at] = line.split('\t')
    if (!ref?.startsWith('origin/') || ref === 'origin/HEAD') continue
    branches.push({ name: ref.slice('origin/'.length), at: Number(at) * 1000 })
  }
  return branches
}

// every word of the query in the name, case ignored, newest first
export function searchBranches(branches: RemoteBranch[], query: string): RemoteBranch[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return []
  return branches
    .filter(b => words.every(w => b.name.toLowerCase().includes(w)))
    .sort((a, b) => b.at - a.at)
    .slice(0, SEARCH_MAX)
}

// origin/HEAD: what CW starts a task from when Orky passes no base
export async function readRepoDefault(run: Runner, cwd: string): Promise<string | null> {
  const result = await run('git', ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], cwd)
  const ref = result.code === 0 ? result.stdout.trim() : ''
  return ref.startsWith('origin/') ? ref.slice('origin/'.length) : null
}

export async function remoteBranchExists(run: Runner, cwd: string, base: string): Promise<boolean> {
  const name = base.replace(/^origin\//, '')
  const result = await run('git', ['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${name}`], cwd)
  return result.code === 0
}

export async function fetchOrigin(run: Runner, cwd: string): Promise<{ ok: boolean; error?: string }> {
  const result = await run('git', ['fetch', 'origin', '--prune', '--quiet'], cwd)
  return result.code === 0 ? { ok: true } : { ok: false, error: (result.stderr || result.stdout).trim().split('\n')[0] || 'git fetch failed' }
}

// a task's own pick, else its project's setting; null leaves the choice to CW (origin/HEAD)
export async function resolveStartBase(run: Runner, cwd: string, requested: string | undefined, saved: string | null): Promise<{ base: string | null } | { error: string }> {
  const pick = requested?.trim() || saved?.trim() || ''
  if (!pick) return { base: null }
  const base = checkBaseName(pick)
  if (!base) return { error: `Invalid base branch "${pick}"` }
  if (!(await remoteBranchExists(run, cwd, base))) return { error: `${base} does not exist. Fetch the branches or check the name.` }
  return { base }
}
