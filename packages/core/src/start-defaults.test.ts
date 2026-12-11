import { describe, it, expect, afterAll } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkStartDefaults, readStartDefaults, writeStartDefaults } from './start-defaults.js'

const DIR = mkdtempSync(join(tmpdir(), 'start-defaults-'))
afterAll(() => rmSync(DIR, { recursive: true, force: true }))

describe('checkStartDefaults', () => {
  it('keeps a harness and model per session type', () => {
    expect(checkStartDefaults({ review: { harness: 'codex', model: 'gpt-6-luna' }, loop: { model: 'haiku' } }))
      .toEqual({ review: { harness: 'codex', model: 'gpt-6-luna' }, loop: { model: 'haiku' } })
  })

  it('drops empty choices', () => {
    expect(checkStartDefaults({ task: {}, general: { model: '' } })).toEqual({})
  })

  it('refuses unknown types, bad names and a loop off Claude Code', () => {
    expect(checkStartDefaults({ deploy: { harness: 'codex' } })).toBeNull()
    expect(checkStartDefaults({ task: { harness: 'Bad Harness' } })).toBeNull()
    expect(checkStartDefaults({ task: { model: '--dangerous' } })).toBeNull()
    expect(checkStartDefaults({ loop: { harness: 'codex' } })).toBeNull()
    expect(checkStartDefaults([])).toBeNull()
    expect(checkStartDefaults(null)).toBeNull()
  })
})

describe('readStartDefaults', () => {
  it('reads back what was written', () => {
    const file = join(DIR, 'nested', 'start-defaults.json')
    writeStartDefaults(file, { task: { model: 'opus' } })
    expect(readStartDefaults(file)).toEqual({ task: { model: 'opus' } })
  })

  it('answers no defaults for a missing or broken file', () => {
    expect(readStartDefaults(join(DIR, 'missing.json'))).toEqual({})
    const broken = join(DIR, 'broken.json')
    writeFileSync(broken, '{ nope')
    expect(readStartDefaults(broken)).toEqual({})
  })
})
