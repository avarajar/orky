import type { PhoneStatus } from '@forge-dev/core'

export type PhoneStepId = 'tailscale' | 'listener' | 'serve' | 'pair'

export interface PhoneStep { id: PhoneStepId; done: boolean; text: string; command?: string }

export const TAILSCALE_DOWNLOAD = 'https://tailscale.com/download'

// the Phone page's setup, in the order it has to happen
export function phoneSteps(status: PhoneStatus): PhoneStep[] {
  const { tailscale, listening, serve, phoneUrl, devices } = status
  const tailscaleStep: PhoneStep = tailscale.installed && tailscale.ip
    ? { id: 'tailscale', done: true, text: `Tailscale is connected${tailscale.userspace ? ' in userspace mode' : ''} (${tailscale.ip})` }
    : tailscale.installed
      ? { id: 'tailscale', done: false, text: 'Open Tailscale on this Mac and connect' }
      : { id: 'tailscale', done: false, text: 'Install Tailscale on this Mac and on the phone, signed in to the same account' }
  // a userspace daemon gives the Mac no tailnet address: the listener is on loopback and only `tailscale serve` reaches it
  const loopbackOnly = tailscale.userspace && !serve.configured
  const listenerStep: PhoneStep = listening
    ? { id: 'listener', done: true, text: loopbackOnly ? 'Phone access is on, on this Mac only until HTTPS is set up' : `Phone access is on at ${listening.host}:${listening.port}` }
    : { id: 'listener', done: false, text: 'Turn on Phone access' }
  const serveStep: PhoneStep = serve.configured
    ? { id: 'serve', done: true, text: `HTTPS is on: ${phoneUrl ?? ''}`.trim() }
    : {
        id: 'serve', done: false,
        text: tailscale.userspace
          ? 'Set up HTTPS: in userspace mode it is the only way the phone reaches this Mac'
          : 'Set up HTTPS, so the phone can use the microphone, install Orky and get notifications',
        ...(serve.command ? { command: serve.command } : {}),
      }
  const n = devices.length
  const pairStep: PhoneStep = n > 0
    ? { id: 'pair', done: true, text: `${n} phone${n === 1 ? '' : 's'} paired` }
    : { id: 'pair', done: false, text: 'Pair a phone' }
  return [tailscaleStep, listenerStep, serveStep, pairStep]
}

export function durationText(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / 60_000))
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  if (h === 0) return `${m} m`
  return m === 0 ? `${h} h` : `${h} h ${m} m`
}

// a session key is project::sessionDir; the session's own name is what people recognise
const sessionLabel = (key: string) => key.includes('::') ? key.slice(key.indexOf('::') + 2) : key

export function awakeLine(k: PhoneStatus['keepAwake'], now: number): string {
  if (!k.enabled) return 'off'
  if (k.onPower === false) return k.batteryWhileWorking && k.running > 0 ? `on battery · awake while ${k.running} run` : 'on battery · will sleep'
  if (k.mode === 'always') return 'on power · always awake'
  if (k.running > 0) return `on power · awake while ${k.running} run`
  if (k.holding && k.reason) return k.until ? `awake ${durationText(k.until - now)} more for ${sessionLabel(k.reason)}` : `awake while ${sessionLabel(k.reason)} waits on you`
  return 'on power · sleeps when idle'
}

// the hours a waiting session holds the Mac up, as the Phone page's picker offers them
export const waitingHoursText = (h: number | null): string => h === null ? 'No limit' : `${h} h`

export function lastSeenText(at: number, now: number): string {
  const ms = now - at
  if (ms < 2 * 60_000) return 'just now'
  if (ms < 60 * 60_000) return `${Math.floor(ms / 60_000)} min ago`
  if (ms < 24 * 60 * 60_000) return `${Math.floor(ms / (60 * 60_000))} h ago`
  return `${Math.floor(ms / (24 * 60 * 60_000))} d ago`
}
