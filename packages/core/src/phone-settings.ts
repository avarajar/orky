import { existsSync, readFileSync } from 'node:fs'
import { writePrivateFile } from './private-file.js'
import { isWaitingHours, type KeepAwakeMode, type WaitingHours } from './keep-awake.js'

// <dataDir>/phone.json: whether the phone can reach Orky, whether Orky keeps the Mac awake, and the
// tailscale serve entry Orky made itself (only that one is removed when phone access is turned off)
export interface PhoneSettings {
  enabled: boolean
  keepAwake: boolean
  keepAwakeMode: KeepAwakeMode
  waitingHours: WaitingHours
  batteryWhileWorking: boolean
  port: number | null
  serveOwned: boolean
}

const DEFAULTS: PhoneSettings = { enabled: false, keepAwake: false, keepAwakeMode: 'sessions', waitingHours: 2, batteryWhileWorking: false, port: null, serveOwned: false }

export function readPhoneSettings(file: string): PhoneSettings {
  if (!existsSync(file)) return { ...DEFAULTS }
  try {
    const raw = JSON.parse(readFileSync(file, 'utf-8')) as Partial<PhoneSettings>
    return {
      enabled: raw.enabled === true,
      keepAwake: raw.keepAwake === true,
      keepAwakeMode: raw.keepAwakeMode === 'always' ? 'always' : 'sessions',
      waitingHours: isWaitingHours(raw.waitingHours) ? raw.waitingHours : DEFAULTS.waitingHours,
      batteryWhileWorking: raw.batteryWhileWorking === true,
      port: Number.isInteger(raw.port) && (raw.port as number) > 0 && (raw.port as number) < 65536 ? raw.port as number : null,
      serveOwned: raw.serveOwned === true,
    }
  } catch {
    return { ...DEFAULTS }
  }
}

export function writePhoneSettings(file: string, settings: PhoneSettings): void {
  writePrivateFile(file, JSON.stringify(settings, null, 2))
}
