import type { CWProject } from './cw-types.js'
import { createLimiter, type Runner } from './task-review.js'

export interface ProjectRepository { url: string }
export interface RepositoriesView { repositories: Record<string, ProjectRepository> }

const TTL_MS = 5 * 60_000
const READS_AT_ONCE = 4

// host:path, git's short ssh form; a path before the colon means a local folder
const SCP_RE = /^(?:[^@/\s]+@)?([^:/@\s]+):(?!\/\/)(\S+)$/
// an ssh alias for a second account, such as github.com-work
const HOST_ALIAS_RE = /^(github\.com|gitlab\.com|bitbucket\.org)-[\w.-]+$/i

function sshHost(host: string): string | null {
  const known = HOST_ALIAS_RE.exec(host)?.[1] ?? (host.toLowerCase() === 'ssh.github.com' ? 'github.com' : host)
  // a name without a dot is an alias only this machine's ssh config knows
  return known.includes('.') ? known : null
}

// a remote as the https page a browser opens, with no credentials; null for a local path
export function repositoryUrl(remote: string): string | null {
  const text = remote.trim()
  let host: string | null
  let path: string
  try {
    if (/^(https?|ssh|git\+ssh|git):\/\//i.test(text)) {
      const url = new URL(text)
      const web = /^https?:$/.test(url.protocol)
      host = !web ? sshHost(url.hostname) : url.protocol === 'https:' ? url.host : url.hostname
      path = url.pathname
    } else {
      const scp = SCP_RE.exec(text)
      if (!scp) return null
      host = sshHost(scp[1])
      path = scp[2].replace(/[?#].*$/, '')
    }
    path = path.replace(/^\/+|\/+$/g, '').replace(/\.git$/i, '')
    if (!host || !path) return null
    const link = new URL(`https://${host}/${path}`)
    return link.pathname === '/' ? null : `${link.origin}${link.pathname}`
  } catch {
    return null
  }
}

// each CW project's origin as a web link, read from its clone and kept for five minutes
export class Repositories {
  private readonly cache = new Map<string, { at: number; url: Promise<string | null> }>()
  private readonly limit = createLimiter(READS_AT_ONCE)

  constructor(private readonly deps: { run: Runner; projects: () => Record<string, CWProject>; now?: () => number }) {}

  async list(fresh = false): Promise<Record<string, ProjectRepository>> {
    const projects = Object.entries(this.deps.projects()).filter(([, p]) => typeof p?.path === 'string' && p.path)
    const paths = new Set(projects.map(([, p]) => p.path))
    for (const path of this.cache.keys()) if (!paths.has(path)) this.cache.delete(path)
    if (fresh) this.cache.clear()
    const found = await Promise.all(projects.map(async ([name, p]) => [name, await this.read(p.path)] as const))
    return Object.fromEntries(found.flatMap(([name, url]) => (url ? [[name, { url }]] : [])))
  }

  private read(path: string): Promise<string | null> {
    const now = (this.deps.now ?? Date.now)()
    const hit = this.cache.get(path)
    if (hit && now - hit.at < TTL_MS) return hit.url
    const url = this.limit(async () => {
      const result = await this.deps.run('git', ['remote', 'get-url', 'origin'], path)
      return result.code === 0 ? repositoryUrl(result.stdout) : null
    }).catch(() => null)
    this.cache.set(path, { at: now, url })
    return url
  }
}
