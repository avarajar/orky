import { describe, it, expect, afterEach } from 'vitest'
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readPhoneSettings, writePhoneSettings } from './phone-settings.js'

const dirs: string[] = []
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }) })
const file = () => { const d = mkdtempSync(join(tmpdir(), 'forge-phone-')); dirs.push(d); return join(d, 'phone.json') }

describe('phone settings', () => {
  it('reads defaults when the file is missing', () => {
    expect(readPhoneSettings(file())).toEqual({ enabled: false, keepAwake: false, keepAwakeMode: 'sessions', waitingHours: 2, batteryWhileWorking: false, port: null, serveOwned: false })
  })

  it('round-trips and writes mode 0600', () => {
    const f = file()
    writePhoneSettings(f, { enabled: true, keepAwake: true, keepAwakeMode: 'always', waitingHours: null, batteryWhileWorking: true, port: 3101, serveOwned: true })
    expect(readPhoneSettings(f)).toEqual({ enabled: true, keepAwake: true, keepAwakeMode: 'always', waitingHours: null, batteryWhileWorking: true, port: 3101, serveOwned: true })
    expect(statSync(f).mode & 0o777).toBe(0o600)
  })

  it('falls back to the defaults for an unknown mode or hours', () => {
    const f = file()
    writeFileSync(f, JSON.stringify({ keepAwake: true, keepAwakeMode: 'nap', waitingHours: 3 }))
    expect(readPhoneSettings(f)).toMatchObject({ keepAwake: true, keepAwakeMode: 'sessions', waitingHours: 2 })
  })
})
