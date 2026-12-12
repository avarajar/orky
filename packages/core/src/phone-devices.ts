import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs'

// Phones paired with Orky. A pairing code (6 digits, single use, 5 minutes, 5 wrong tries) is exchanged
// for a device token: 32 random bytes the phone keeps in an HttpOnly cookie. Only the token's SHA-256
// hash is stored, in <dataDir>/devices.json, so the file alone lets nobody in.

export interface PhoneDevice { id: string; name: string; createdAt: number; lastSeen: number }

// what the browser's PushManager hands out; Orky keeps one per device
export interface PushSubscriptionJSON { endpoint: string; keys: { p256dh: string; auth: string } }

interface StoredDevice extends PhoneDevice { hash: string; subscription?: PushSubscriptionJSON }

interface PendingCode { digest: Buffer; expiresAt: number; tries: number }

export const DEVICE_COOKIE = 'forge_device'
const CODE_TTL_MS = 5 * 60_000
const MAX_TRIES = 5
const SEEN_EVERY_MS = 60_000
const COOKIE_MAX_AGE_S = 90 * 24 * 60 * 60

const sha256 = (value: string): Buffer => createHash('sha256').update(value).digest()

export class PhoneDevices {
  private readonly file: string
  private readonly now: () => number
  private code: PendingCode | null = null

  constructor(o: { file: string; now?: () => number }) {
    this.file = o.file
    this.now = o.now ?? Date.now
  }

  // one live code at a time: a new one replaces the previous
  newCode(): { code: string; expiresAt: number } {
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
    const expiresAt = this.now() + CODE_TTL_MS
    this.code = { digest: sha256(code), expiresAt, tries: 0 }
    return { code, expiresAt }
  }

  endCodes(): void {
    this.code = null
  }

  redeem(code: string, name: string): { token: string; device: PhoneDevice } | { error: 'invalid' | 'expired' | 'locked' } {
    const pending = this.code
    if (!pending) return { error: 'invalid' }
    if (this.now() > pending.expiresAt) {
      this.code = null
      return { error: 'expired' }
    }
    if (pending.tries >= MAX_TRIES) return { error: 'locked' }
    if (!timingSafeEqual(pending.digest, sha256(String(code)))) {
      pending.tries++
      return { error: 'invalid' }
    }
    this.code = null
    const token = randomBytes(32).toString('base64url')
    const at = this.now()
    const stored: StoredDevice = { id: randomBytes(8).toString('hex'), name: cleanName(name), createdAt: at, lastSeen: at, hash: sha256(token).toString('hex') }
    this.write([...this.read(), stored])
    return { token, device: publicDevice(stored) }
  }

  verify(token: string | undefined): PhoneDevice | null {
    if (!token) return null
    const digest = sha256(token)
    const all = this.read()
    // compare against every device so the time taken does not say which one matched
    let found: StoredDevice | null = null
    for (const device of all) {
      const stored = Buffer.from(device.hash, 'hex')
      if (stored.length === digest.length && timingSafeEqual(stored, digest)) found = device
    }
    if (!found) return null
    const at = this.now()
    if (at - found.lastSeen >= SEEN_EVERY_MS) {
      found.lastSeen = at
      this.write(all)
    }
    return publicDevice(found)
  }

  list(): PhoneDevice[] {
    return this.read().map(publicDevice)
  }

  rename(id: string, name: string): boolean {
    const all = this.read()
    const device = all.find((d) => d.id === id)
    if (!device) return false
    device.name = cleanName(name)
    this.write(all)
    return true
  }

  revoke(id: string): boolean {
    const all = this.read()
    const rest = all.filter((d) => d.id !== id)
    if (rest.length === all.length) return false
    this.write(rest)
    return true
  }

  // a device's push subscription; null forgets it. False for an unknown device
  setSubscription(id: string, subscription: PushSubscriptionJSON | null): boolean {
    const all = this.read()
    const device = all.find((d) => d.id === id)
    if (!device) return false
    if (subscription) device.subscription = subscription
    else delete device.subscription
    this.write(all)
    return true
  }

  subscriptions(): Array<{ deviceId: string; subscription: PushSubscriptionJSON }> {
    return this.read().flatMap((d) => (d.subscription ? [{ deviceId: d.id, subscription: d.subscription }] : []))
  }

  // a subscription the push service says is gone, whichever device holds it
  dropSubscription(endpoint: string): void {
    const all = this.read()
    let changed = false
    for (const d of all) if (d.subscription?.endpoint === endpoint) { delete d.subscription; changed = true }
    if (changed) this.write(all)
  }

  private read(): StoredDevice[] {
    if (!existsSync(this.file)) return []
    try {
      const raw = JSON.parse(readFileSync(this.file, 'utf-8')) as { devices?: unknown }
      if (!Array.isArray(raw.devices)) return []
      return raw.devices.filter((d): d is StoredDevice =>
        !!d && typeof d.id === 'string' && typeof d.name === 'string' && typeof d.hash === 'string'
        && typeof d.createdAt === 'number' && typeof d.lastSeen === 'number')
    } catch {
      return []
    }
  }

  private write(devices: StoredDevice[]): void {
    writeFileSync(this.file, JSON.stringify({ devices }, null, 2), { mode: 0o600 })
    chmodSync(this.file, 0o600)
  }
}

function publicDevice(d: StoredDevice): PhoneDevice {
  return { id: d.id, name: d.name, createdAt: d.createdAt, lastSeen: d.lastSeen }
}

function cleanName(name: string): string {
  const trimmed = String(name).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 64)
  return trimmed || 'Phone'
}

// HttpOnly keeps the token from page scripts, SameSite=Strict from other sites; Secure when it came over HTTPS
export function deviceCookie(token: string, secure: boolean): string {
  return [
    `${DEVICE_COOKIE}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${COOKIE_MAX_AGE_S}`,
    ...(secure ? ['Secure'] : []),
  ].join('; ')
}

export function deviceTokenFrom(cookieHeader: string | undefined): string | undefined {
  if (!cookieHeader) return undefined
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=')
    if (eq === -1) continue
    if (part.slice(0, eq).trim() === DEVICE_COOKIE) return part.slice(eq + 1).trim() || undefined
  }
  return undefined
}

export function deviceName(userAgent: string | undefined): string {
  if (!userAgent) return 'Phone'
  if (/iPhone/.test(userAgent)) return 'iPhone'
  if (/iPad/.test(userAgent)) return 'iPad'
  if (/Android/.test(userAgent)) return 'Android phone'
  return 'Phone'
}
