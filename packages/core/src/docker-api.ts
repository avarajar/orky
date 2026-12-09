import { request } from 'node:http'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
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
  // a JSON body; raw answers the bytes as a Buffer instead of parsed JSON
  body?: unknown
  raw?: boolean
}

export type DockerCall = (req: DockerRequest) => Promise<unknown>

// One Engine API call over the Unix socket; JSON in, JSON out, a Docker error message as DockerApiError
export function dockerClient(socketPath: string): DockerCall {
  return ({ method = 'GET', path, query, timeoutMs = 60_000, body, raw }) => new Promise((resolve, reject) => {
    const qs = query && Object.keys(query).length ? `?${new URLSearchParams(query).toString()}` : ''
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body))
    const headers: Record<string, string | number> = { Host: 'docker' }
    if (payload) { headers['Content-Type'] = 'application/json'; headers['Content-Length'] = payload.length }
    const req = request({ socketPath, path: `${path}${qs}`, method, headers, timeout: timeoutMs }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (c: Buffer) => chunks.push(c))
      res.on('end', () => {
        const bytes = Buffer.concat(chunks)
        if (raw && (res.statusCode ?? 500) < 400) { resolve(bytes); return }
        const text = bytes.toString('utf8')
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
    req.end(payload ?? undefined)
  })
}

// Docker's exec stream without a TTY: frames of an 8-byte header (stream id, 3 zero bytes, big-endian length) then the bytes
export function demux(bytes: Buffer): { stdout: string; stderr: string } {
  // a runtime that answers without framing: take it all as stdout
  const framed = bytes.length >= 8 && bytes[0] <= 2 && bytes[1] === 0 && bytes[2] === 0 && bytes[3] === 0
  if (!framed) return { stdout: bytes.toString('utf8'), stderr: '' }
  const out: Buffer[] = []
  const err: Buffer[] = []
  let i = 0
  while (i + 8 <= bytes.length) {
    const kind = bytes[i]
    const size = bytes.readUInt32BE(i + 4)
    const frame = bytes.subarray(i + 8, i + 8 + size)
    if (kind === 2) err.push(frame); else out.push(frame)
    i += 8 + size
  }
  return { stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') }
}

export interface ExecResult { code: number; stdout: string; stderr: string }

// Runs a command in a running container, like docker exec, and waits for it
export async function dockerExec(call: DockerCall, container: string, cmd: string[], opts: { env?: string[]; timeoutMs?: number } = {}): Promise<ExecResult> {
  const created = await call({ method: 'POST', path: `/containers/${encodeURIComponent(container)}/exec`, body: { AttachStdout: true, AttachStderr: true, Cmd: cmd, Env: opts.env ?? [] } }) as { Id: string }
  const bytes = await call({ method: 'POST', path: `/exec/${encodeURIComponent(created.Id)}/start`, body: { Detach: false, Tty: false }, raw: true, timeoutMs: opts.timeoutMs ?? 120_000 }) as Buffer
  const info = await call({ path: `/exec/${encodeURIComponent(created.Id)}/json` }) as { ExitCode?: number | null }
  return { code: info.ExitCode ?? -1, ...demux(bytes) }
}

// The docker CLI's current context and where it points, read from ~/.docker like `docker context show` does
export interface DockerContextInfo { current: string; host: string | null; contexts: Array<{ name: string; host: string }> }

export function readDockerContext(home = homedir(), env: NodeJS.ProcessEnv = process.env): DockerContextInfo {
  const dir = join(home, '.docker')
  const contexts: Array<{ name: string; host: string }> = []
  try {
    for (const id of readdirSync(join(dir, 'contexts', 'meta'))) {
      try {
        const meta = JSON.parse(readFileSync(join(dir, 'contexts', 'meta', id, 'meta.json'), 'utf8')) as { Name?: string; Endpoints?: { docker?: { Host?: string } } }
        if (meta.Name && meta.Endpoints?.docker?.Host) contexts.push({ name: meta.Name, host: meta.Endpoints.docker.Host })
      } catch { /* a broken context */ }
    }
  } catch { /* no contexts */ }
  let current = env.DOCKER_CONTEXT?.trim() || ''
  if (!current) { try { current = (JSON.parse(readFileSync(join(dir, 'config.json'), 'utf8')) as { currentContext?: string }).currentContext ?? '' } catch { /* none */ } }
  if (!current) current = 'default'
  const host = current === 'default' ? 'unix:///var/run/docker.sock' : contexts.find(c => c.name === current)?.host ?? null
  return { current, host, contexts }
}

// Makes the context that points at this socket the docker CLI's current one, like `docker context use <name>`
export function useDockerContextFor(socketPath: string, home = homedir()): string {
  const want = `unix://${socketPath}`
  const ctx = readDockerContext(home, {}).contexts.find(c => c.host === want)
  if (!ctx) throw new DockerApiError(`No docker context points at ${socketPath}`, 404)
  const file = join(home, '.docker', 'config.json')
  let config: Record<string, unknown> = {}
  try { config = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown> } catch { /* start fresh */ }
  config.currentContext = ctx.name
  writeFileSync(file, JSON.stringify(config, null, '\t'))
  return ctx.name
}
