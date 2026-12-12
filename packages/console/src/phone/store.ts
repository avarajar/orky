import { signal } from '@preact/signals'
import type { CWSession, SessionStateEntry } from '@forge-dev/core'
import { showToast } from '@forge-dev/ui'
import { phoneFetch, phonePost } from './phoneApi.js'
import type { PhoneMe } from './config.js'

// the phone's own copies of what the desktop console polls, read through phoneFetch so a 401 or a dead Mac shows
export const phoneSpaces = signal<CWSession[] | null>(null)
export const phoneStates = signal<Record<string, SessionStateEntry>>({})
export const phoneMe = signal<PhoneMe | null>(null)

const STATES_MS = 2000
const SPACES_MS = 10_000
const ME_MS = 30_000

export async function loadSpaces(): Promise<void> {
  const res = await phoneFetch<CWSession[]>('/api/cw/spaces')
  if (res.ok && Array.isArray(res.data)) phoneSpaces.value = res.data
}

export async function loadStates(): Promise<void> {
  const res = await phoneFetch<{ states: Record<string, SessionStateEntry> }>('/api/cw/session-states')
  if (res.ok && res.data?.states) phoneStates.value = res.data.states
}

// keep-awake for the header; until the route exists the header shows nothing
export async function loadMe(): Promise<void> {
  const res = await phoneFetch<PhoneMe>('/api/phone/me')
  phoneMe.value = res.ok && res.data?.keepAwake ? res.data : null
}

// Retry and coming back to the app: everything at once
export const refreshPhone = () => Promise.all([loadStates(), loadSpaces(), loadMe()]).then(() => undefined)

let users = 0
let timers: Array<ReturnType<typeof setInterval>> = []
const visible = () => document.visibilityState === 'visible'
const onVisibility = () => { if (visible()) void refreshPhone() }

// polls while anyone watches and the app is on screen; a hidden web app asks for nothing
export function watchPhoneData(): () => void {
  if (users++ === 0) {
    void refreshPhone()
    timers = [
      setInterval(() => { if (visible()) void loadStates() }, STATES_MS),
      setInterval(() => { if (visible()) void loadSpaces() }, SPACES_MS),
      setInterval(() => { if (visible()) void loadMe() }, ME_MS),
    ]
    document.addEventListener('visibilitychange', onVisibility)
  }
  return () => {
    if (--users > 0) return
    timers.forEach(clearInterval)
    timers = []
    document.removeEventListener('visibilitychange', onVisibility)
  }
}

// a session with no terminal starts on the Mac with no console open; Orky leaves a live one as it is
export async function resumeSession(project: string, sessionDir: string): Promise<boolean> {
  const res = await phonePost<{ ok: true; live: boolean }>(`/api/cw/launch/${encodeURIComponent(project)}/${encodeURIComponent(sessionDir)}`, {})
  if (!res.ok) {
    if (res.kind === 'refused') showToast(`Could not resume it: ${res.error}`, 'error')
    return false
  }
  if (!res.data.live) showToast('Resumed on the Mac', 'success')
  void loadStates()
  return true
}
