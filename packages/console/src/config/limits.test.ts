import { describe, expect, it } from 'vitest'
import type { AccountUsage, UsageWindow } from '@forge-dev/core'
import { tightest, warmTone, windowMs, windowPace } from './limits.js'

const H = 3_600_000
const now = Date.parse('2026-12-01T12:00:00Z')
const win = (over: Partial<UsageWindow> = {}): UsageWindow =>
  ({ label: '5 h', percent: 50, resetsAt: new Date(now + 2.5 * H).toISOString(), severity: 'normal', scope: null, ...over })
const acc = (account: string, windows: UsageWindow[], state: AccountUsage['state'] = 'ok'): AccountUsage =>
  ({ account, harness: 'claude', state, windows, detail: null, stale: false })

describe('windowMs', () => {
  it('parses hours and days', () => {
    expect(windowMs('5 h')).toBe(5 * H)
    expect(windowMs('1 h')).toBe(H)
    expect(windowMs('24 h')).toBe(24 * H)
    expect(windowMs('7 d')).toBe(7 * 24 * H)
    expect(windowMs('30 d')).toBe(30 * 24 * H)
  })
  it('returns null for anything else', () => {
    expect(windowMs('weekly')).toBeNull()
    expect(windowMs('5 m')).toBeNull()
    expect(windowMs('')).toBeNull()
  })
})

describe('windowPace', () => {
  it('computes the elapsed fraction', () => {
    expect(windowPace(win(), now)?.elapsed).toBeCloseTo(0.5)
  })
  it('clamps elapsed to 0..1', () => {
    expect(windowPace(win({ resetsAt: new Date(now - H).toISOString() }), now)?.elapsed).toBe(1)
    expect(windowPace(win({ resetsAt: new Date(now + 9 * H).toISOString() }), now)?.elapsed).toBe(0)
  })
  it('is under pace below the elapsed share', () => {
    expect(windowPace(win({ percent: 40 }), now)?.ahead).toBe(false)
  })
  it('allows a 2 point margin before it is ahead', () => {
    expect(windowPace(win({ percent: 51 }), now)?.ahead).toBe(false)
    expect(windowPace(win({ percent: 53 }), now)?.ahead).toBe(true)
  })
  it('runs out only past 75 percent and ahead', () => {
    expect(windowPace(win({ percent: 70 }), now)?.runsOutMs).toBeNull()
    const p = windowPace(win({ percent: 80 }), now)
    // 80 % in half of 5 h: 100 % after 3.125 h, 0.625 h from now
    expect(p?.runsOutMs).toBeCloseTo(0.625 * H)
  })
  it('does not run out when under pace even past 75 percent', () => {
    expect(windowPace(win({ percent: 80, resetsAt: new Date(now + 0.5 * H).toISOString() }), now)?.runsOutMs).toBeNull()
  })
  it('is null without a reset or a known length', () => {
    expect(windowPace(win({ resetsAt: null }), now)).toBeNull()
    expect(windowPace(win({ label: 'weekly' }), now)).toBeNull()
    expect(windowPace(win({ resetsAt: 'nope' }), now)).toBeNull()
  })
})

describe('tightest', () => {
  it('picks the highest percent among unscoped windows of ok accounts', () => {
    const r = tightest([
      acc('a', [win({ percent: 30 }), win({ percent: 95, scope: 'opus' })]),
      acc('b', [win({ percent: 60 })]),
      acc('c', [win({ percent: 99 })], 'expired'),
    ])
    expect(r?.account).toBe('b')
    expect(r?.window.percent).toBe(60)
  })
  it('breaks ties by the earlier reset', () => {
    const r = tightest([
      acc('a', [win({ percent: 60, resetsAt: new Date(now + 4 * H).toISOString() })]),
      acc('b', [win({ percent: 60, resetsAt: new Date(now + 1 * H).toISOString() })]),
    ])
    expect(r?.account).toBe('b')
  })
  it('is null when nothing qualifies', () => {
    expect(tightest([])).toBeNull()
    expect(tightest([acc('a', [win({ scope: 'x' })])])).toBeNull()
  })
})

describe('warmTone', () => {
  it('follows the thresholds', () => {
    expect(warmTone(79)).toBe('--green')
    expect(warmTone(80)).toBe('--state-wait')
    expect(warmTone(89)).toBe('--state-wait')
    expect(warmTone(90)).toBe('--state-err')
  })
  it('takes custom thresholds', () => {
    expect(warmTone(59, 60, 80)).toBe('--green')
    expect(warmTone(60, 60, 80)).toBe('--state-wait')
    expect(warmTone(80, 60, 80)).toBe('--state-err')
  })
})
