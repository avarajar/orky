import { join } from 'node:path'
import QRCode from 'qrcode'
import type { Runner } from './task-review.js'
import type { KeepAwake, KeepAwakeMode, KeepAwakeStatus, WaitingHours } from './keep-awake.js'

// what PUT /api/phone/keep-awake may change; what it leaves out stays
export interface KeepAwakeChange { on?: boolean; mode?: KeepAwakeMode; waitingHours?: WaitingHours; batteryWhileWorking?: boolean }
import type { PhoneDevice, PhoneDevices } from './phone-devices.js'
import { readPhoneSettings, writePhoneSettings, type PhoneSettings } from './phone-settings.js'
import { readServe, readTailscale, serveCommand, serveTarget, startServe, stopServe, tailscaleCli, type TailscaleCli } from './tailscale.js'

// Phone access: a second listener on the Mac's Tailscale address that serves the phone gateway, the
// `tailscale serve` entry that puts HTTPS in front of it, and pairing codes. Off by default; the state
// lives in <dataDir>/phone.json so it comes back after a restart.

export interface PhoneStatus {
  enabled: boolean
  listening: { host: string; port: number } | null
  tailscale: { installed: boolean; ip: string | null; dnsName: string | null; userspace: boolean }
  serve: { configured: boolean; owned: boolean; command: string | null }
  phoneUrl: string | null
  keepAwake: KeepAwakeStatus
  devices: PhoneDevice[]
  error?: string
}

export interface PhoneAccessOptions {
  dataDir: string
  run: Runner
  // the CLI and its daemon socket; found again on every call when left out, so a daemon set up later is used
  tailscale?: TailscaleCli
  keepAwake: KeepAwake
  devices: PhoneDevices
  // the main listener's port, known once it listens; the phone listener takes the next one by default
  mainPort: () => number | null
  listen: (host: string, port: number) => Promise<{ close: () => void }>
  // FORGE_PHONE_HOST: listen there instead of the Tailscale IP (local testing)
  hostOverride?: string
}

const LOOPBACK = '127.0.0.1'
const RESUME_EVERY_MS = 30_000
const RESUME_TRIES = 20

export class PhoneAccess {
  private readonly o: PhoneAccessOptions
  private readonly file: string
  private listener: { host: string; port: number; close: () => void } | null = null
  private error: string | undefined
  // serialises on/off so two clicks never open two listeners
  private queue: Promise<unknown> = Promise.resolve()

  private retry: ReturnType<typeof setTimeout> | null = null

  constructor(o: PhoneAccessOptions) {
    this.o = o
    this.file = join(o.dataDir, 'phone.json')
  }

  private cli(): TailscaleCli {
    return this.o.tailscale ?? tailscaleCli()
  }

  // a userspace daemon gives the Mac no Tailscale address to bind: listen on loopback, where `tailscale serve` forwards
  private hostFor(tailscale: { ip: string | null; userspace: boolean }): string | null {
    if (this.o.hostOverride) return this.o.hostOverride
    if (tailscale.userspace && tailscale.ip) return LOOPBACK
    return tailscale.ip
  }

  private settings(): PhoneSettings {
    return readPhoneSettings(this.file)
  }

  private save(change: Partial<PhoneSettings>): void {
    writePhoneSettings(this.file, { ...this.settings(), ...change })
  }

  private serial<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work, work)
    this.queue = next.catch(() => {})
    return next
  }

  keepAwakeStatus(): Promise<KeepAwakeStatus> {
    return this.o.keepAwake.status()
  }

  async status(): Promise<PhoneStatus> {
    const settings = this.settings()
    const cli = this.cli()
    const [tailscale, serve, keepAwake] = await Promise.all([
      readTailscale(this.o.run, cli),
      readServe(this.o.run, cli),
      this.o.keepAwake.status(),
    ])
    const host = this.listener?.host ?? this.hostFor(tailscale)
    const port = this.listener?.port ?? this.port()
    const target = host && port ? serveTarget(host, port) : null
    const configured = !!this.listener && !!target && serve.https443 === target
    let phoneUrl: string | null = null
    if (this.listener && configured && tailscale.dnsName) phoneUrl = `https://${tailscale.dnsName}`
    else if (this.listener && this.listener.host !== LOOPBACK) phoneUrl = `http://${this.listener.host}:${this.listener.port}`
    return {
      enabled: !!this.listener,
      listening: this.listener ? { host: this.listener.host, port: this.listener.port } : null,
      tailscale: { installed: tailscale.installed, ip: tailscale.ip, dnsName: tailscale.dnsName, userspace: tailscale.userspace },
      serve: { configured, owned: settings.serveOwned, command: target ? serveCommand(target, cli) : null },
      phoneUrl,
      keepAwake,
      devices: this.o.devices.list(),
      ...(this.error ? { error: this.error } : tailscale.error && !this.o.hostOverride ? { error: tailscale.error } : {}),
    }
  }

  private port(): number | null {
    const saved = this.settings().port
    if (saved) return saved
    const main = this.o.mainPort()
    return main ? main + 1 : null
  }

  setEnabled(on: boolean): Promise<PhoneStatus> {
    return this.serial(async () => {
      this.error = undefined
      if (on) await this.open()
      else { this.stopRetry(); await this.shut() }
      return this.status()
    })
  }

  // at startup, after the main listener is up: back on if it was on (a failure leaves phone.json as is). Tailscale
  // often has no address yet right after a login or a reboot, so it tries again every 30 s for 10 minutes
  async resume(attempt = 0): Promise<void> {
    this.stopRetry()
    if (!this.settings().enabled) return
    await this.serial(async () => { this.error = undefined; await this.open() })
    if (this.listener || attempt >= RESUME_TRIES || !this.settings().enabled) return
    this.retry = setTimeout(() => { void this.resume(attempt + 1) }, RESUME_EVERY_MS)
    this.retry.unref?.()
  }

  private stopRetry(): void {
    if (this.retry) clearTimeout(this.retry)
    this.retry = null
  }

  private async open(): Promise<void> {
    if (this.listener) return
    const host = this.o.hostOverride ?? this.hostFor(await readTailscale(this.o.run, this.cli()))
    if (!host) {
      this.error = 'Tailscale has no IPv4 address on this Mac. Install Tailscale, sign in and connect, then try again.'
      return
    }
    const port = this.port()
    if (!port) {
      this.error = 'Orky is not listening yet.'
      return
    }
    try {
      const handle = await this.o.listen(host, port)
      this.listener = { host, port, close: handle.close }
      this.save({ enabled: true })
    } catch (err) {
      this.error = `Could not listen on ${host}:${port}: ${(err as Error).message}`
    }
  }

  private async shut(): Promise<void> {
    this.listener?.close()
    this.listener = null
    this.o.devices.endCodes()
    const settings = this.settings()
    if (settings.serveOwned) {
      const stopped = await stopServe(this.o.run, this.cli())
      if (!stopped.ok) this.error = `Could not remove the tailscale serve entry: ${stopped.error}`
    }
    this.save({ enabled: false, serveOwned: false })
  }

  async setKeepAwake(change: KeepAwakeChange): Promise<PhoneStatus> {
    this.o.keepAwake.configure({ enabled: change.on, mode: change.mode, waitingHours: change.waitingHours, batteryWhileWorking: change.batteryWhileWorking })
    const saved: Partial<PhoneSettings> = {}
    if (change.on !== undefined) saved.keepAwake = change.on
    if (change.mode !== undefined) saved.keepAwakeMode = change.mode
    if (change.waitingHours !== undefined) saved.waitingHours = change.waitingHours
    if (change.batteryWhileWorking !== undefined) saved.batteryWhileWorking = change.batteryWhileWorking
    this.save(saved)
    return this.status()
  }

  setupServe(): Promise<PhoneStatus> {
    return this.serial(async () => {
      this.error = undefined
      if (!this.listener) {
        this.error = 'Turn on Phone access first.'
        return this.status()
      }
      const result = await startServe(this.o.run, serveTarget(this.listener.host, this.listener.port), this.cli())
      if (result.ok) this.save({ serveOwned: true })
      else this.error = `tailscale serve failed: ${result.error}`
      return this.status()
    })
  }

  async pairCode(): Promise<{ code: string; expiresAt: number; url: string | null; qrSvg: string | null }> {
    if (!this.listener) throw new PhoneAccessOff()
    const { phoneUrl } = await this.status()
    const { code, expiresAt } = this.o.devices.newCode()
    const url = phoneUrl ? `${phoneUrl}/pair?code=${code}` : null
    const qrSvg = url ? await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }) : null
    return { code, expiresAt, url, qrSvg }
  }

  // Orky quitting leaves the serve entry: it points at a closed port and the next start reuses it
  dispose(): void {
    this.stopRetry()
    this.listener?.close()
    this.listener = null
  }
}

export class PhoneAccessOff extends Error {
  constructor() { super('Phone access is off') }
}
