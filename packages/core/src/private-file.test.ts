import { describe, it, expect, afterEach } from 'vitest'
import { mkdtempSync, rmSync, readFileSync, readdirSync, statSync, writeFileSync, linkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { writePrivateFile } from './private-file.js'
import { PhoneDevices } from './phone-devices.js'

const dirs: string[] = []
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }) })
const tmp = () => { const d = mkdtempSync(join(tmpdir(), 'forge-private-')); dirs.push(d); return d }

describe('writePrivateFile', () => {
  it('replaces the file whole, so a reader never sees half of it, and leaves no temp file', () => {
    const dir = tmp()
    const file = join(dir, 'devices.json')
    writeFileSync(file, 'old')
    // an in-place write would change what this second name shows; a rename leaves it on the old content
    linkSync(file, join(dir, 'before.json'))
    writePrivateFile(file, 'new')
    expect(readFileSync(file, 'utf-8')).toBe('new')
    expect(readFileSync(join(dir, 'before.json'), 'utf-8')).toBe('old')
    expect(statSync(file).mode & 0o777).toBe(0o600)
    expect(readdirSync(dir).sort()).toEqual(['before.json', 'devices.json'])
  })

  it('is what PhoneDevices writes with', () => {
    const dir = tmp()
    const file = join(dir, 'devices.json')
    const devices = new PhoneDevices({ file })
    const { code } = devices.newCode()
    devices.redeem(code, 'Phone')
    linkSync(file, join(dir, 'before.json'))
    devices.rename(devices.list()[0]!.id, 'Work phone')
    expect(readFileSync(join(dir, 'before.json'), 'utf-8')).not.toContain('Work phone')
  })
})
