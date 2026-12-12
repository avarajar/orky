import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PhoneDevices, DEVICE_COOKIE, deviceCookie, deviceTokenFrom, deviceName } from './phone-devices.js'

describe('PhoneDevices', () => {
  let dir: string
  let file: string
  let now: number
  let devices: PhoneDevices

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'forge-phone-devices-'))
    file = join(dir, 'devices.json')
    now = 1_000_000
    devices = new PhoneDevices({ file, now: () => now })
  })

  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('makes six-digit codes that last five minutes', () => {
    const { code, expiresAt } = devices.newCode()
    expect(code).toMatch(/^\d{6}$/)
    expect(expiresAt).toBe(now + 5 * 60_000)
  })

  it('a code pairs once', () => {
    const { code } = devices.newCode()
    const first = devices.redeem(code, 'iPhone')
    expect('token' in first).toBe(true)
    expect(devices.redeem(code, 'iPhone')).toEqual({ error: 'invalid' })
  })

  it('a new code replaces the previous one', () => {
    const old = devices.newCode().code
    let fresh = devices.newCode().code
    while (fresh === old) fresh = devices.newCode().code
    expect(devices.redeem(old, 'iPhone')).toEqual({ error: 'invalid' })
    expect('token' in devices.redeem(fresh, 'iPhone')).toBe(true)
  })

  it('a code expires after 5 minutes', () => {
    const { code } = devices.newCode()
    now += 5 * 60_000 + 1
    expect(devices.redeem(code, 'iPhone')).toEqual({ error: 'expired' })
  })

  it('five wrong tries end the code', () => {
    const { code } = devices.newCode()
    const wrong = code === '000000' ? '111111' : '000000'
    for (let i = 0; i < 5; i++) expect(devices.redeem(wrong, 'iPhone')).toEqual({ error: 'invalid' })
    expect(devices.redeem(code, 'iPhone')).toEqual({ error: 'locked' })
  })

  it('endCodes ends a pending code', () => {
    const { code } = devices.newCode()
    devices.endCodes()
    expect(devices.redeem(code, 'iPhone')).toEqual({ error: 'invalid' })
  })

  it('the token verifies and is stored only as a hash', () => {
    const { code } = devices.newCode()
    const result = devices.redeem(code, 'iPhone')
    if (!('token' in result)) throw new Error('pairing failed')
    expect(result.token).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(devices.verify(result.token)?.id).toBe(result.device.id)
    expect(devices.verify('not-a-token')).toBeNull()
    expect(devices.verify(undefined)).toBeNull()
    const content = readFileSync(file, 'utf-8')
    expect(content).not.toContain(result.token)
    expect(statSync(file).mode & 0o777).toBe(0o600)
    // a fresh instance reads the same file
    expect(new PhoneDevices({ file, now: () => now }).verify(result.token)?.name).toBe('iPhone')
  })

  it('updates last seen at most once a minute', () => {
    const { code } = devices.newCode()
    const result = devices.redeem(code, 'iPhone')
    if (!('token' in result)) throw new Error('pairing failed')
    now += 30_000
    expect(devices.verify(result.token)?.lastSeen).toBe(1_000_000)
    now += 31_000
    expect(devices.verify(result.token)?.lastSeen).toBe(now)
    expect(new PhoneDevices({ file }).list()[0].lastSeen).toBe(now)
  })

  it('lists and renames devices without their hashes', () => {
    const { code } = devices.newCode()
    const result = devices.redeem(code, 'iPhone')
    if (!('token' in result)) throw new Error('pairing failed')
    expect(devices.rename(result.device.id, 'Work phone')).toBe(true)
    expect(devices.rename('nope', 'x')).toBe(false)
    expect(devices.list()).toEqual([{ id: result.device.id, name: 'Work phone', createdAt: now, lastSeen: now }])
  })

  it('revoke ends the device', () => {
    const { code } = devices.newCode()
    const result = devices.redeem(code, 'iPhone')
    if (!('token' in result)) throw new Error('pairing failed')
    expect(devices.revoke(result.device.id)).toBe(true)
    expect(devices.verify(result.token)).toBeNull()
    expect(devices.list()).toEqual([])
    expect(devices.revoke(result.device.id)).toBe(false)
  })
})

describe('device cookie', () => {
  it('is HttpOnly, SameSite=Strict and lasts 90 days, Secure over HTTPS', () => {
    const plain = deviceCookie('abc', false)
    expect(plain).toBe(`${DEVICE_COOKIE}=abc; Path=/; HttpOnly; SameSite=Strict; Max-Age=7776000`)
    expect(deviceCookie('abc', true)).toBe(`${plain}; Secure`)
  })

  it('reads the token back from a Cookie header', () => {
    expect(deviceTokenFrom(`a=1; ${DEVICE_COOKIE}=tok-en_1; b=2`)).toBe('tok-en_1')
    expect(deviceTokenFrom('a=1')).toBeUndefined()
    expect(deviceTokenFrom(undefined)).toBeUndefined()
  })
})

describe('deviceName', () => {
  it('deviceName reads the user agent', () => {
    expect(deviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toBe('iPhone')
    expect(deviceName('Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)')).toBe('iPad')
    expect(deviceName('Mozilla/5.0 (Linux; Android 15; Pixel 9) Mobile')).toBe('Android phone')
    expect(deviceName('curl/8.7.1')).toBe('Phone')
    expect(deviceName(undefined)).toBe('Phone')
  })
})
