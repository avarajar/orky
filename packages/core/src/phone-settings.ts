import { existsSync, readFileSync, writeFileSync, chmodSync } from 'node:fs'

// <dataDir>/phone.json: whether the phone can reach Orky, whether Orky keeps the Mac awake, and the
// tailscale serve entry Orky made itself (only that one is removed when phone access is turned off)
export interface PhoneSettings {
  enabled: boolean
  keepAwake: boolean
  port: number | null
  serveOwned: boolean
}

const DEFAULTS: PhoneSettings = { enabled: false, keepAwake: false, port: null, serveOwned: false }

export function readPhoneSettings(file: string): PhoneSettings {
  if (!existsSync(file)) return { ...DEFAULTS }
  try {
    const raw = JSON.parse(readFileSync(file, 'utf-8')) as Partial<PhoneSettings>
    return {
      enabled: raw.enabled === true,
      keepAwake: raw.keepAwake === true,
      port: Number.isInteger(raw.port) && (raw.port as number) > 0 && (raw.port as number) < 65536 ? raw.port as number : null,
      serveOwned: raw.serveOwned === true,
    }
  } catch {
    return { ...DEFAULTS }
  }
}

export function writePhoneSettings(file: string, settings: PhoneSettings): void {
  writeFileSync(file, JSON.stringify(settings, null, 2), { mode: 0o600 })
  chmodSync(file, 0o600)
}
