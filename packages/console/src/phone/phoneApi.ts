import { signal } from '@preact/signals'

// null until the first answer; false once anything answers 401 (no device cookie, or a revoked one)
export const paired = signal<boolean | null>(null)
// false while the Mac does not answer: asleep, Orky stopped, or the network gone
export const reachable = signal<boolean>(true)

export type PhoneFailure = { ok: false; kind: 'unpaired' | 'unreachable' | 'refused'; status?: number; error?: string }
export type PhoneResult<T> = { ok: true; data: T } | PhoneFailure

// a sleeping Mac never answers, so a request gives up instead of spinning
const TIMEOUT_MS = 15_000
// what `tailscale serve` answers when Orky behind it is down
const GATEWAY_DOWN = new Set([502, 503, 504])

// every request of the phone layout goes through here, so a 401 always lands on the pairing screen and a dead Mac on the banner
export async function phoneFetch<T>(path: string, init?: RequestInit, timeoutMs = TIMEOUT_MS): Promise<PhoneResult<T>> {
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), timeoutMs)
  let res: Response
  try {
    res = await fetch(path, { credentials: 'same-origin', ...init, signal: abort.signal })
  } catch {
    reachable.value = false
    return { ok: false, kind: 'unreachable' }
  } finally {
    clearTimeout(timer)
  }
  if (GATEWAY_DOWN.has(res.status)) {
    reachable.value = false
    return { ok: false, kind: 'unreachable', status: res.status }
  }
  reachable.value = true
  if (res.status === 401) {
    paired.value = false
    return { ok: false, kind: 'unpaired', status: 401 }
  }
  const body = await res.json().catch(() => null) as (T & { error?: string }) | null
  if (!res.ok) return { ok: false, kind: 'refused', status: res.status, error: body?.error ?? `Request failed (${res.status})` }
  paired.value = true
  return { ok: true, data: body as T }
}

export const phonePost = <T>(path: string, body: unknown, timeoutMs?: number) =>
  phoneFetch<T>(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, timeoutMs)

// The shared console code the phone reuses (starting a task, dictation, MCP defaults) calls fetch itself; the
// phone page wraps window.fetch with this so those requests also time out on a sleeping Mac, raise the banner
// and land on pairing after a 401
export function trackedFetch(base: typeof fetch): typeof fetch {
  return async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (!new URL(url, 'http://phone').pathname.startsWith('/api/')) return base(input, init)
    let timer: ReturnType<typeof setTimeout> | undefined
    let signal = init?.signal ?? undefined
    if (!signal) {
      const abort = new AbortController()
      timer = setTimeout(() => abort.abort(), TIMEOUT_MS)
      signal = abort.signal
    }
    try {
      const res = await base(input, { ...init, signal })
      if (GATEWAY_DOWN.has(res.status)) reachable.value = false
      else {
        reachable.value = true
        if (res.status === 401) paired.value = false
      }
      return res
    } catch (err) {
      reachable.value = false
      throw err
    } finally {
      clearTimeout(timer)
    }
  }
}

/* ── Routes ── */

export type PhoneRoute = { view: 'list' } | { view: 'session' | 'screen'; project: string; sessionDir: string }

const decode = (part: string): string | null => {
  try { return decodeURIComponent(part) } catch { return null }
}

// /phone is the list, /phone/s/<project>/<sessionDir> one session; anything else falls back to the list
export function phoneRoute(pathname: string): PhoneRoute {
  const m = /^\/phone\/s\/([^/]+)\/([^/]+)(\/screen)?\/?$/.exec(pathname)
  if (!m) return { view: 'list' }
  const project = decode(m[1]), sessionDir = decode(m[2])
  return project && sessionDir ? { view: m[3] ? 'screen' : 'session', project, sessionDir } : { view: 'list' }
}

export const sessionPath = (project: string, sessionDir: string): string =>
  `/phone/s/${encodeURIComponent(project)}/${encodeURIComponent(sessionDir)}`

// the session's terminal as it looks on the Mac, read only
export const screenPath = (project: string, sessionDir: string): string => `${sessionPath(project, sessionDir)}/screen`

/* ── Pairing ── */

// a scanned QR whose code the Mac refused comes back as /phone?pair=<why>, with no cookie
const PAIR_REFUSALS: Record<string, string> = {
  invalid: 'That code is not valid',
  expired: 'That code expired — make a new one on the Mac',
  locked: 'Too many tries — make a new code on the Mac',
}

export const pairMessage = (search: string): string => PAIR_REFUSALS[new URLSearchParams(search).get('pair') ?? ''] ?? ''
