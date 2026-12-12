import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Runner, RunResult } from './task-review.js'
import { PhoneAccess } from './phone-access.js'
import { PhoneDevices } from './phone-devices.js'
import { KeepAwake } from './keep-awake.js'
import { StateTracker } from './session-state.js'
import { readPhoneSettings, writePhoneSettings } from './phone-settings.js'

// made-up tailnet values
const IP = '100.101.102.103'
const DNS = 'studio-mac.example-tailnet.ts.net'
const ok = (stdout: string): RunResult => ({ code: 0, stdout, stderr: '' })

interface FakeTailscale { ip: string | null; serve443: string | null; calls: string[][]; tun?: boolean }

function tailscaleRunner(ts: FakeTailscale): Runner {
  return async (_bin, args) => {
    ts.calls.push(args)
    const line = args.join(' ')
    if (line === 'ip -4') return ts.ip ? ok(`${ts.ip}\n`) : { code: 1, stdout: '', stderr: 'Tailscale is stopped.' }
    if (line === 'status --json') return ok(JSON.stringify({ TUN: ts.tun ?? true, Self: { DNSName: `${DNS}.` } }))
    if (line === 'serve status --json') {
      return ok(JSON.stringify(ts.serve443 ? { Web: { [`${DNS}:443`]: { Handlers: { '/': { Proxy: ts.serve443 } } } } } : {}))
    }
    if (args[0] === 'serve' && args[1] === '--bg') { ts.serve443 = args[3]; return ok('') }
    if (line === 'serve --https=443 off') { ts.serve443 = null; return ok('') }
    return { code: 1, stdout: '', stderr: 'unexpected' }
  }
}

describe('PhoneAccess', () => {
  let dir: string
  let ts: FakeTailscale
  let listens: Array<{ host: string; port: number; closed: boolean }>
  let states: StateTracker
  let keepAwake: KeepAwake
  let devices: PhoneDevices
  let access: PhoneAccess

  const make = (o: { hostOverride?: string } = {}) => new PhoneAccess({
    dataDir: dir,
    run: tailscaleRunner(ts),
    tailscale: { bin: 'tailscale', socket: null },
    keepAwake,
    devices,
    mainPort: () => 3000,
    listen: async (host, port) => {
      const entry = { host, port, closed: false }
      listens.push(entry)
      return { close: () => { entry.closed = true } }
    },
    ...o,
  })

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'forge-phone-access-'))
    ts = { ip: IP, serve443: null, calls: [] }
    listens = []
    states = new StateTracker()
    keepAwake = new KeepAwake({ states, spawn: (() => ({ kill: () => true })) as never, onBattery: async () => false })
    devices = new PhoneDevices({ file: join(dir, 'devices.json') })
    access = make()
  })

  afterEach(() => {
    access.dispose()
    keepAwake.dispose()
    states.dispose()
    rmSync(dir, { recursive: true, force: true })
  })

  it('starts off, with nothing listening', async () => {
    const status = await access.status()
    expect(status.enabled).toBe(false)
    expect(status.listening).toBeNull()
    expect(status.tailscale).toEqual({ installed: true, ip: IP, dnsName: DNS, userspace: false })
    expect(status.phoneUrl).toBeNull()
    expect(listens).toHaveLength(0)
  })

  it('turning on listens on the Tailscale IP at port + 1', async () => {
    const status = await access.setEnabled(true)
    expect(listens).toEqual([{ host: IP, port: 3001, closed: false }])
    expect(status.enabled).toBe(true)
    expect(status.listening).toEqual({ host: IP, port: 3001 })
    expect(status.phoneUrl).toBe(`http://${IP}:3001`)
    expect(status.serve).toEqual({ configured: false, owned: false, command: `tailscale serve --bg --https=443 http://${IP}:3001` })
    expect(readPhoneSettings(join(dir, 'phone.json')).enabled).toBe(true)
    // turning on twice does not open a second listener
    await access.setEnabled(true)
    expect(listens).toHaveLength(1)
  })

  it('with Tailscale in userspace, listens on loopback and reaches the phone only through tailscale serve', async () => {
    ts.tun = false
    const status = await access.setEnabled(true)
    expect(listens).toEqual([{ host: '127.0.0.1', port: 3001, closed: false }])
    expect(status.tailscale.userspace).toBe(true)
    expect(status.phoneUrl).toBeNull()
    expect(status.serve.command).toBe('tailscale serve --bg --https=443 http://127.0.0.1:3001')
    const served = await access.setupServe()
    expect(ts.serve443).toBe('http://127.0.0.1:3001')
    expect(served.serve.configured).toBe(true)
    expect(served.phoneUrl).toBe(`https://${DNS}`)
  })

  it('uses the port from phone.json and the host override', async () => {
    writePhoneSettings(join(dir, 'phone.json'), { enabled: false, keepAwake: false, port: 4555, serveOwned: false })
    const local = make({ hostOverride: '127.0.0.2' })
    const status = await local.setEnabled(true)
    expect(status.listening).toEqual({ host: '127.0.0.2', port: 4555 })
    local.dispose()
  })

  it('keeps trying after a start where Tailscale had no address yet', async () => {
    vi.useFakeTimers()
    try {
      writeFileSync(join(dir, 'phone.json'), JSON.stringify({ enabled: true, keepAwake: false, port: null, serveOwned: false }))
      ts.ip = null
      await access.resume()
      expect(listens).toHaveLength(0)
      await vi.advanceTimersByTimeAsync(30_000)
      expect(listens).toHaveLength(0)
      ts.ip = IP
      await vi.advanceTimersByTimeAsync(30_000)
      expect(listens.map(l => l.host)).toEqual([IP])
      await vi.advanceTimersByTimeAsync(120_000)
      expect(listens).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('stops trying once turned off', async () => {
    vi.useFakeTimers()
    try {
      writeFileSync(join(dir, 'phone.json'), JSON.stringify({ enabled: true, keepAwake: false, port: null, serveOwned: false }))
      ts.ip = null
      await access.resume()
      await access.setEnabled(false)
      ts.ip = IP
      await vi.advanceTimersByTimeAsync(120_000)
      expect(listens).toHaveLength(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('refuses to turn on without a Tailscale IP', async () => {
    ts.ip = null
    const status = await access.setEnabled(true)
    expect(listens).toHaveLength(0)
    expect(status.listening).toBeNull()
    expect(status.enabled).toBe(false)
    expect(status.error).toMatch(/Tailscale/)
  })

  it('reports a listener that cannot open', async () => {
    const failing = new PhoneAccess({
      dataDir: dir, run: tailscaleRunner(ts), tailscale: { bin: 'tailscale', socket: null }, keepAwake, devices, mainPort: () => 3000,
      listen: async () => { throw Object.assign(new Error('listen EADDRINUSE'), { code: 'EADDRINUSE' }) },
    })
    const status = await failing.setEnabled(true)
    expect(status.listening).toBeNull()
    expect(status.error).toMatch(/3001/)
    failing.dispose()
  })

  it('turning off closes the listener and removes only a serve entry it made', async () => {
    // an entry someone else made stays
    ts.serve443 = 'http://127.0.0.1:8080'
    await access.setEnabled(true)
    await access.setEnabled(false)
    expect(listens[0].closed).toBe(true)
    expect(ts.serve443).toBe('http://127.0.0.1:8080')
    expect(ts.calls.some((a) => a.join(' ') === 'serve --https=443 off')).toBe(false)

    // the one Orky made goes
    await access.setEnabled(true)
    const set = await access.setupServe()
    expect(set.serve).toEqual({ configured: true, owned: true, command: `tailscale serve --bg --https=443 http://${IP}:3001` })
    const off = await access.setEnabled(false)
    expect(ts.serve443).toBeNull()
    expect(off.serve.owned).toBe(false)
    expect(off.enabled).toBe(false)
    expect(readPhoneSettings(join(dir, 'phone.json'))).toMatchObject({ enabled: false, serveOwned: false })
  })

  it('ends a pending pairing code when turned off, and keeps paired devices', async () => {
    await access.setEnabled(true)
    const paired = devices.newCode()
    devices.redeem(paired.code, 'iPhone')
    const { code } = await access.pairCode()
    await access.setEnabled(false)
    expect(devices.redeem(code, 'iPad')).toEqual({ error: 'invalid' })
    expect((await access.status()).devices).toHaveLength(1)
  })

  it('pairCode returns a URL on the ts.net name and an SVG QR when serve is set up', async () => {
    await access.setEnabled(true)
    await access.setupServe()
    const status = await access.status()
    expect(status.phoneUrl).toBe(`https://${DNS}`)
    const pair = await access.pairCode()
    expect(pair.code).toMatch(/^\d{6}$/)
    expect(pair.url).toBe(`https://${DNS}/pair?code=${pair.code}`)
    expect(pair.qrSvg).toMatch(/^<svg[\s\S]*<\/svg>\s*$/)
    expect('token' in devices.redeem(pair.code, 'iPhone')).toBe(true)
  })

  it('refuses a pairing code while phone access is off', async () => {
    await expect(access.pairCode()).rejects.toThrow(/off/)
  })

  it('switches keep-awake and remembers it', async () => {
    const status = await access.setKeepAwake({ on: true })
    expect(status.keepAwake.enabled).toBe(true)
    expect(readPhoneSettings(join(dir, 'phone.json')).keepAwake).toBe(true)
    await access.setKeepAwake({ mode: 'always' })
    await access.setKeepAwake({ waitingHours: null })
    expect(readPhoneSettings(join(dir, 'phone.json'))).toMatchObject({ keepAwake: true, keepAwakeMode: 'always', waitingHours: null })
    expect((await access.setKeepAwake({ on: false })).keepAwake).toMatchObject({ enabled: false, mode: 'always', waitingHours: null })
  })

  it('resume turns phone access back on when it was on', async () => {
    writePhoneSettings(join(dir, 'phone.json'), { enabled: true, keepAwake: false, port: null, serveOwned: false })
    await access.resume()
    expect(listens).toEqual([{ host: IP, port: 3001, closed: false }])
  })

  it('resume leaves it off when it was off', async () => {
    await access.resume()
    expect(listens).toHaveLength(0)
  })
})
