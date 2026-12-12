import { spawn as nodeSpawn, execFile } from 'node:child_process'
import type { StateTracker, SessionStateEntry } from './session-state.js'

// Keeps the Mac from sleeping while sessions need it and it is on power. `caffeinate -s` holds only on
// AC by itself, and `-w` ends it with Orky, so a crash never leaves the Mac awake.

export const WORKING_GRACE_MS = 20 * 60_000
export const WAITING_CAP_MS = 2 * 60 * 60_000
const RECHECK_MS = 60_000

// the latest moment any session still wants the Mac awake, and which one; null when none does
export function awakeReason(
  states: Record<string, SessionStateEntry>,
  lastWorking: Record<string, number>,
  now: number,
): { until: number; key: string } | null {
  let best: { until: number; key: string } | null = null
  const consider = (key: string, until: number) => {
    if (until > now && (!best || until > best.until)) best = { until, key }
  }
  for (const [key, entry] of Object.entries(states)) {
    if (entry.state === 'working') consider(key, now + WORKING_GRACE_MS)
    else if (entry.state === 'waiting' || entry.state === 'permission') consider(key, entry.since + WAITING_CAP_MS)
  }
  for (const [key, at] of Object.entries(lastWorking)) consider(key, at + WORKING_GRACE_MS)
  return best
}

interface Holder { kill: () => boolean }

export interface KeepAwakeStatus {
  enabled: boolean
  onPower: boolean | null
  holding: boolean
  until: number | null
  reason: string | null
  // sessions working right now (the phone header's "awake while 3 run")
  running: number
}

export interface KeepAwakeOptions {
  states: StateTracker
  spawn?: (cmd: string, args: string[], opts: { stdio: 'ignore' }) => Holder & { on?: (e: string, f: () => void) => unknown }
  onBattery?: () => Promise<boolean>
  now?: () => number
}

const readBattery = (): Promise<boolean> => new Promise((resolve) => {
  execFile('pmset', ['-g', 'ps'], { timeout: 5000 }, (err, stdout) => resolve(!err && stdout.includes('Battery Power')))
})

export class KeepAwake {
  private enabled = false
  private holder: Holder | null = null
  private reason: { until: number; key: string } | null = null
  private lastWorking: Record<string, number> = {}
  private releaseTimer: ReturnType<typeof setTimeout> | null = null
  private readonly recheck: ReturnType<typeof setInterval>
  private readonly states: StateTracker
  private readonly spawn: NonNullable<KeepAwakeOptions['spawn']>
  private readonly onBattery: () => Promise<boolean>
  private readonly now: () => number

  constructor(options: KeepAwakeOptions) {
    this.states = options.states
    this.spawn = options.spawn ?? ((cmd, args, opts) => nodeSpawn(cmd, args, opts))
    this.onBattery = options.onBattery ?? readBattery
    this.now = options.now ?? Date.now
    this.recheck = setInterval(() => this.evaluate(), RECHECK_MS)
    this.recheck.unref?.()
  }

  setEnabled(on: boolean): void {
    this.enabled = on
    this.evaluate()
  }

  // wired to StateTracker's onChange
  onState(key: string, entry: SessionStateEntry, prev: SessionStateEntry | undefined): void {
    if (prev?.state === 'working' && entry.state !== 'working') this.lastWorking[key] = this.now()
    if (entry.state === 'working' || entry.state === 'exited') delete this.lastWorking[key]
    this.evaluate()
  }

  async status(): Promise<KeepAwakeStatus> {
    let onPower: boolean | null = null
    try { onPower = !(await this.onBattery()) } catch { onPower = null }
    const running = Object.values(this.states.snapshot()).filter((e) => e.state === 'working').length
    return { enabled: this.enabled, onPower, holding: this.holder !== null, until: this.reason?.until ?? null, reason: this.reason?.key ?? null, running }
  }

  dispose(): void {
    clearInterval(this.recheck)
    this.release()
  }

  private evaluate(): void {
    const now = this.now()
    for (const [key, at] of Object.entries(this.lastWorking)) if (at + WORKING_GRACE_MS <= now) delete this.lastWorking[key]
    this.reason = this.enabled ? awakeReason(this.states.snapshot(), this.lastWorking, now) : null
    if (!this.reason) return this.release()
    if (!this.holder) {
      try {
        const child = this.spawn('caffeinate', ['-s', '-w', String(process.pid)], { stdio: 'ignore' })
        child.on?.('error', () => { if (this.holder === child) this.holder = null })
        this.holder = child
      } catch {
        this.holder = null
      }
    }
    if (this.releaseTimer) clearTimeout(this.releaseTimer)
    this.releaseTimer = setTimeout(() => this.evaluate(), Math.max(1000, this.reason.until - now + 1))
    this.releaseTimer.unref?.()
  }

  private release(): void {
    if (this.releaseTimer) clearTimeout(this.releaseTimer)
    this.releaseTimer = null
    this.reason = null
    if (this.holder) {
      try { this.holder.kill() } catch { /* already gone */ }
      this.holder = null
    }
  }
}
