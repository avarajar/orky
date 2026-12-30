import { renameSync, rmSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'

// Writes a file only this user can read, whole: to a temp file beside it, then renamed over it, so a crash
// mid-write leaves the old file (devices.json losing every paired phone, say) and never half of the new one
export function writePrivateFile(file: string, data: string | Uint8Array): void {
  const temp = `${file}.${randomBytes(4).toString('hex')}.tmp`
  try {
    writeFileSync(temp, data, { mode: 0o600 })
    renameSync(temp, file)
  } catch (err) {
    rmSync(temp, { force: true })
    throw err
  }
}
