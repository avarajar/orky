import { request } from 'node:http'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export type DockerRuntime = 'kiri' | 'docker' | 'custom'

export interface DockerSocket {
  runtime: DockerRuntime
  path: string
}

// FORGE_DOCKER_SOCKET, then Kiri's socket, then the standard one; Kiri is the recommended runtime
export function findDockerSocket(env: NodeJS.ProcessEnv = process.env, exists: (p: string) => boolean = existsSync, home = homedir()): DockerSocket | null {
  const custom = env.FORGE_DOCKER_SOCKET?.trim()
  if (custom) return { runtime: 'custom', path: custom.replace(/^unix:\/\//, '') }
  const kiri = join(home, '.kiri', 'run', 'docker.sock')
  if (exists(kiri)) return { runtime: 'kiri', path: kiri }
  if (exists('/var/run/docker.sock')) return { runtime: 'docker', path: '/var/run/docker.sock' }
  return null
}

export class DockerApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

export interface DockerRequest {
  method?: 'GET' | 'POST' | 'DELETE'
  path: string
  query?: Record<string, string>
  timeoutMs?: number
}

export type DockerCall = (req: DockerRequest) => Promise<unknown>

// One Engine API call over the Unix socket; JSON in, JSON out, a Docker error message as DockerApiError
export function dockerClient(socketPath: string): DockerCall {
  return ({ method = 'GET', path, query, timeoutMs = 60_000 }) => new Promise((resolve, reject) => {
    const qs = query && Object.keys(query).length ? `?${new URLSearchParams(query).toString()}` : ''
    const req = request({ socketPath, path: `${path}${qs}`, method, headers: { Host: 'docker' }, timeout: timeoutMs }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (c: Buffer) => chunks.push(c))
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        let body: unknown = text
        try { body = text ? JSON.parse(text) : null } catch { /* plain text */ }
        const status = res.statusCode ?? 500
        if (status >= 400) {
          const message = body && typeof body === 'object' && 'message' in body ? String((body as { message: unknown }).message) : text || `HTTP ${status}`
          reject(new DockerApiError(message, status))
        } else resolve(body)
      })
    })
    req.on('timeout', () => req.destroy(new DockerApiError('Docker did not answer in time', 504)))
    req.on('error', (err) => reject(err instanceof DockerApiError ? err : new DockerApiError(err.message, 503)))
    req.end()
  })
}
