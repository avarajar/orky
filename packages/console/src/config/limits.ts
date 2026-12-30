import type { AccountUsage, UsageWindow } from '@forge-dev/core'

const HOUR = 3_600_000

// "5 h", "7 d": the length of a usage window
export const windowMs = (label: string): number | null => {
  const m = /^(\d+)\s*([hd])$/.exec(label.trim())
  if (!m) return null
  return Number(m[1]) * (m[2] === 'h' ? HOUR : 24 * HOUR)
}

export interface WindowPace { elapsed: number; ahead: boolean; runsOutMs: number | null }

// how much of the window has passed against how much of it is used
export const windowPace = (w: UsageWindow, now: number): WindowPace | null => {
  const length = windowMs(w.label)
  if (!w.resetsAt || length === null) return null
  const reset = new Date(w.resetsAt).getTime()
  if (!Number.isFinite(reset)) return null
  const elapsed = Math.max(0, Math.min(1, 1 - (reset - now) / length))
  const ahead = w.percent / 100 > elapsed + 0.02
  let runsOutMs: number | null = null
  if (ahead && w.percent > 75 && elapsed > 0) {
    // time to 100 % at the rate so far, counted from now
    runsOutMs = Math.max(0, (100 / w.percent - 1) * elapsed * length)
  }
  return { elapsed, ahead, runsOutMs }
}

export interface Tightest { account: string; harness: string; window: UsageWindow }

const resetTime = (w: UsageWindow): number => (w.resetsAt ? new Date(w.resetsAt).getTime() : Infinity)

// the unscoped window closest to its limit; a tie goes to the one that resets first
export const tightest = (usage: AccountUsage[]): Tightest | null => {
  let best: Tightest | null = null
  for (const u of usage) {
    if (u.state !== 'ok') continue
    for (const w of u.windows) {
      if (w.scope) continue
      if (!best || w.percent > best.window.percent || (w.percent === best.window.percent && resetTime(w) < resetTime(best.window))) {
        best = { account: u.account, harness: u.harness, window: w }
      }
    }
  }
  return best
}

// green is fine, amber close to the limit, red almost out
export const warmTone = (percent: number, warnAt = 80, hotAt = 90): string =>
  percent >= hotAt ? '--state-err' : percent >= warnAt ? '--state-wait' : '--green'

// "40 m", "2 h 10 m"
export const spanText = (ms: number): string => {
  const minutes = Math.max(1, Math.round(ms / 60_000))
  if (minutes < 60) return `${minutes} m`
  const hours = Math.floor(minutes / 60)
  return `${hours} h${minutes % 60 ? ` ${minutes % 60} m` : ''}`
}
