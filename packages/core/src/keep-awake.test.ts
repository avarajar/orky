import { describe, it, expect, vi, afterEach } from 'vitest'
import { EventEmitter } from 'node:events'
import { awakeReason, KeepAwake, WORKING_GRACE_MS, WAITING_CAP_MS } from './keep-awake.js'
import { StateTracker } from './session-state.js'
import type { SessionStateEntry } from './session-state.js'

const MIN = 60_000
const entry = (state: SessionStateEntry['state'], since: number): SessionStateEntry => ({ state, since, confidence: 1, source: 'hook' })

describe('awakeReason', () => {
  it('keeps the Mac up 20 minutes after work stops', () => {
    const t0 = 1_000_000
    expect(WORKING_GRACE_MS).toBe(20 * MIN)
    expect(awakeReason({ 'p::s': entry('idle', t0) }, { 'p::s': t0 }, t0 + MIN)).toEqual({ until: t0 + 20 * MIN, key: 'p::s' })
    expect(awakeReason({ 'p::s': entry('idle', t0) }, { 'p::s': t0 }, t0 + 21 * MIN)).toBeNull()
  })

  it('keeps the Mac up while a session works', () => {
    expect(awakeReason({ 'p::s': entry('working', 0) }, {}, 5 * MIN)).toEqual({ until: 25 * MIN, key: 'p::s' })
  })

  it('caps a waiting session at 2 hours', () => {
    const t0 = 1_000_000
    expect(WAITING_CAP_MS).toBe(120 * MIN)
    expect(awakeReason({ 'p::s': entry('waiting', t0) }, {}, t0 + MIN)).toEqual({ until: t0 + 120 * MIN, key: 'p::s' })
    expect(awakeReason({ 'p::s': entry('permission', t0) }, {}, t0 + 120 * MIN + 1)).toBeNull()
  })
})

class FakeChild extends EventEmitter { killed = false; kill() { this.killed = true; return true } }

describe('KeepAwake', () => {
  afterEach(() => { vi.useRealTimers() })

  const setup = () => {
    vi.useFakeTimers()
    vi.setSystemTime(0)
    const spawned: Array<{ cmd: string; args: string[]; child: FakeChild }> = []
    const spawn = ((cmd: string, args: string[]) => { const child = new FakeChild(); spawned.push({ cmd, args, child }); return child }) as never
    const listeners: Array<(k: string, e: SessionStateEntry, p: SessionStateEntry | undefined) => void> = []
    const states = new StateTracker({ onChange: (k, e, p) => listeners.forEach(l => l(k, e, p)) })
    const awake = new KeepAwake({ states, spawn, onBattery: async () => false })
    listeners.push((k, e, p) => awake.onState(k, e, p))
    return { spawned, states, awake }
  }

  it('holds caffeinate while there is a reason and releases it after', () => {
    const { spawned, states, awake } = setup()
    awake.setEnabled(true)
    states.track('p::s', 'claude')
    expect(spawned.map(s => [s.cmd, s.args])).toEqual([['caffeinate', ['-s', '-w', String(process.pid)]]])
    states.hookEvent('p::s', { name: 'Stop', sessionId: 'a' })
    expect(spawned).toHaveLength(1)
    vi.advanceTimersByTime(20 * MIN + 1000)
    expect(spawned[0]!.child.killed).toBe(false)
    vi.advanceTimersByTime(120 * MIN)
    expect(spawned[0]!.child.killed).toBe(true)
    awake.dispose(); states.dispose()
  })

  it('never holds when disabled', () => {
    const { spawned, states, awake } = setup()
    states.track('p::s', 'claude')
    vi.advanceTimersByTime(2 * MIN)
    expect(spawned).toHaveLength(0)
    awake.dispose(); states.dispose()
  })

  it('reports how many sessions are working, for the phone header', async () => {
    const { states, awake } = setup()
    awake.setEnabled(true)
    states.track('p::a', 'claude')
    states.track('p::b', 'claude')
    states.hookEvent('p::b', { name: 'Stop', sessionId: 'b' })
    const status = await awake.status()
    expect(status).toMatchObject({ enabled: true, onPower: true, holding: true, running: 1 })
    awake.dispose(); states.dispose()
  })

  it('releases when switched off', () => {
    const { spawned, states, awake } = setup()
    awake.setEnabled(true)
    states.track('p::s', 'claude')
    awake.setEnabled(false)
    expect(spawned[0]!.child.killed).toBe(true)
    awake.dispose(); states.dispose()
  })
})
