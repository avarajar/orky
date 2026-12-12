import { describe, it, expect, vi, beforeEach } from 'vitest'
import { pairMessage, paired, phoneFetch, phoneRoute, reachable, resetReachability, sessionPath, screenPath, trackedFetch, UNREACHABLE_AFTER_MS } from './phoneApi.js'

const fetchMock = vi.fn()
const answer = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body })

beforeEach(() => {
  paired.value = null
  resetReachability()
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

describe('phoneFetch', () => {
  it('hands back the data of a 2xx and marks the phone paired and Orky reachable', async () => {
    reachable.value = false
    fetchMock.mockResolvedValue(answer(200, { states: {} }))
    expect(await phoneFetch('/api/cw/session-states')).toEqual({ ok: true, data: { states: {} } })
    expect(paired.value).toBe(true)
    expect(reachable.value).toBe(true)
  })

  it('reads a 401 as an unpaired phone', async () => {
    fetchMock.mockResolvedValue(answer(401, { error: 'Unauthorized' }))
    expect(await phoneFetch('/api/cw/spaces')).toMatchObject({ ok: false, kind: 'unpaired', status: 401 })
    expect(paired.value).toBe(false)
  })

  it('reads a network error as an unreachable Orky, without raising the banner for one lost request', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    expect(await phoneFetch('/api/cw/spaces')).toEqual({ ok: false, kind: 'unreachable' })
    expect(reachable.value).toBe(true)
  })

  it('raises the banner only once nothing has answered for 2 minutes, and drops it on the next answer', async () => {
    expect(UNREACHABLE_AFTER_MS).toBe(2 * 60_000)
    vi.useFakeTimers()
    // each read that fails is tried again 500 ms later
    const poll = async () => { const p = phoneFetch('/api/cw/session-states'); await vi.advanceTimersByTimeAsync(500); return p }
    try {
      fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
      await poll()
      await vi.advanceTimersByTimeAsync(UNREACHABLE_AFTER_MS - 1000)
      await poll()
      expect(reachable.value).toBe(true)
      await vi.advanceTimersByTimeAsync(1000)
      await poll()
      expect(reachable.value).toBe(false)
      fetchMock.mockResolvedValue(answer(200, {}))
      await poll()
      expect(reachable.value).toBe(true)
      // an answer in between starts the count again
      fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
      await poll()
      await vi.advanceTimersByTimeAsync(UNREACHABLE_AFTER_MS - 1000)
      await poll()
      expect(reachable.value).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('tries a read again once when the network drops it, and never a write', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(answer(200, { states: {} }))
    expect(await phoneFetch('/api/cw/session-states')).toEqual({ ok: true, data: { states: {} } })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    fetchMock.mockReset()
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(answer(200, { ok: true }))
    expect(await phoneFetch('/api/cw/reply/p/s', { method: 'POST' })).toEqual({ ok: false, kind: 'unreachable' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('reads a gateway error from the proxy in front as an unreachable Orky', async () => {
    vi.useFakeTimers()
    try {
      for (const status of [502, 503, 504]) {
        resetReachability()
        fetchMock.mockResolvedValue(answer(status, {}))
        expect(await phoneFetch('/api/cw/spaces')).toMatchObject({ ok: false, kind: 'unreachable', status })
        await vi.advanceTimersByTimeAsync(UNREACHABLE_AFTER_MS)
        await phoneFetch('/api/cw/spaces')
        expect(reachable.value).toBe(false)
      }
    } finally {
      vi.useRealTimers()
    }
  })

  it('passes another refusal on with the server\'s error', async () => {
    fetchMock.mockResolvedValue(answer(409, { error: 'the session has no live terminal' }))
    expect(await phoneFetch('/api/cw/reply/p/s', { method: 'POST' })).toEqual({ ok: false, kind: 'refused', status: 409, error: 'the session has no live terminal' })
    expect(reachable.value).toBe(true)
    expect(paired.value).toBe(null)
  })

  it('gives up on a request that hangs, so nothing spins for ever', async () => {
    vi.useFakeTimers()
    try {
      fetchMock.mockImplementation((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
      }))
      const pending = phoneFetch('/api/cw/spaces')
      await vi.advanceTimersByTimeAsync(20_000)
      expect(await pending).toEqual({ ok: false, kind: 'unreachable' })
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('phoneRoute', () => {
  it('reads the list and a session from the path, segments encoded', () => {
    expect(phoneRoute('/phone')).toEqual({ view: 'list' })
    expect(phoneRoute('/phone/')).toEqual({ view: 'list' })
    expect(phoneRoute('/phone/s/my%20app/task-ABC-1')).toEqual({ view: 'session', project: 'my app', sessionDir: 'task-ABC-1' })
    expect(phoneRoute('/phone/s/only-one')).toEqual({ view: 'list' })
    expect(phoneRoute('/phone/s/%E0%A4%A/x')).toEqual({ view: 'list' })
  })

  it("reads a session's read-only screen", () => {
    expect(phoneRoute('/phone/s/app/task-1/screen')).toEqual({ view: 'screen', project: 'app', sessionDir: 'task-1' })
    expect(screenPath('my app', 'task-ABC/1')).toBe('/phone/s/my%20app/task-ABC%2F1/screen')
  })

  it('builds the path a session opens at', () => {
    expect(sessionPath('my app', 'task-ABC/1')).toBe('/phone/s/my%20app/task-ABC%2F1')
    expect(phoneRoute(sessionPath('my app', 'task-ABC/1'))).toEqual({ view: 'session', project: 'my app', sessionDir: 'task-ABC/1' })
  })
})

describe('pairMessage', () => {
  it('reads why a scanned code was refused from the redirect', () => {
    expect(pairMessage('?pair=invalid')).toBe('That code is not valid')
    expect(pairMessage('?pair=expired')).toBe('That code expired — make a new one on the Mac')
    expect(pairMessage('?pair=locked')).toBe('Too many tries — make a new code on the Mac')
    expect(pairMessage('?pair=other')).toBe('')
    expect(pairMessage('')).toBe('')
  })
})

describe('trackedFetch', () => {
  it('lets the page see a 401 and a dead Mac from any request, and passes the response on', async () => {
    const base = vi.fn()
    const f = trackedFetch(base as unknown as typeof fetch)
    base.mockResolvedValueOnce(answer(401, {}))
    expect((await f('/api/cw/start', { method: 'POST' })).status).toBe(401)
    expect(paired.value).toBe(false)
    base.mockResolvedValueOnce(answer(502, {}))
    expect((await f('/api/voice/transcribe')).status).toBe(502)
    // one lost request is not a dead Mac
    expect(reachable.value).toBe(true)
    base.mockResolvedValueOnce(answer(200, {}))
    await f('/api/voice/status')
    expect(reachable.value).toBe(true)
    base.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await expect(f('/api/cw/start')).rejects.toThrow('Failed to fetch')
    expect(reachable.value).toBe(true)
  })

  it('gives up on a Mac that never answers after 15 s, unless the caller brings its own signal', async () => {
    vi.useFakeTimers()
    const base = vi.fn((_: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_r, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
    }))
    const f = trackedFetch(base as unknown as typeof fetch)
    const hung = f('/api/cw/start').catch(e => e as Error)
    await vi.advanceTimersByTimeAsync(15_000)
    expect(((await hung) as Error).name).toBe('AbortError')
    expect(reachable.value).toBe(true)
    // a hang that ends past the window since the first loss raises the banner
    await vi.advanceTimersByTimeAsync(UNREACHABLE_AFTER_MS - 15_000)
    const again = f('/api/cw/start').catch(e => e as Error)
    await vi.advanceTimersByTimeAsync(15_000)
    await again
    expect(reachable.value).toBe(false)
    const own = new AbortController()
    let settled = false
    void f('/api/cw/remote-control/a/b', { signal: own.signal }).catch(() => {}).finally(() => { settled = true })
    await vi.advanceTimersByTimeAsync(20_000)
    expect(settled).toBe(false)
    own.abort()
    vi.useRealTimers()
  })

  it('leaves requests outside the API alone', async () => {
    const base = vi.fn().mockResolvedValue(answer(401, {}))
    await trackedFetch(base as unknown as typeof fetch)('/assets/x.js')
    expect(paired.value).toBeNull()
  })
})

describe('phoneFetch timeout', () => {
  it('waits longer when asked', async () => {
    vi.useFakeTimers()
    fetchMock.mockImplementation((_: string, init?: RequestInit) => new Promise((resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
      setTimeout(() => resolve(answer(200, { url: 'u' })), 20_000)
    }))
    const res = phoneFetch('/api/cw/remote-control/a/b', { method: 'POST' }, 30_000)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(await res).toEqual({ ok: true, data: { url: 'u' } })
    vi.useRealTimers()
  })
})
