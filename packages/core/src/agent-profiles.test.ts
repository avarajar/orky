import { describe, it, expect, afterAll } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkAgentConfig, readAgentConfig, writeAgentConfig } from './agent-profiles.js'

const DIR = mkdtempSync(join(tmpdir(), 'agent-profiles-'))
afterAll(() => rmSync(DIR, { recursive: true, force: true }))

const opus = { id: 'opus-thinker', name: 'Opus thinker', harness: 'claude', model: 'opus' }
const reviewer = { id: 'codex-reviewer', name: 'Codex reviewer', harness: 'codex', model: 'gpt-6-luna' }

describe('checkAgentConfig', () => {
  it('keeps profiles and the defaults that name them', () => {
    expect(checkAgentConfig({ profiles: [opus, reviewer], defaults: { task: 'opus-thinker', review: 'codex-reviewer', general: '' } }))
      .toEqual({ profiles: [opus, reviewer], defaults: { task: 'opus-thinker', review: 'codex-reviewer' } })
  })

  it('trims names and drops an empty model', () => {
    expect(checkAgentConfig({ profiles: [{ id: 'a', name: '  Quick ', harness: 'claude', model: '' }] }))
      .toEqual({ profiles: [{ id: 'a', name: 'Quick', harness: 'claude' }], defaults: {} })
  })

  it('drops a default naming no profile and a loop default off Claude Code', () => {
    expect(checkAgentConfig({ profiles: [opus, reviewer], defaults: { task: 'missing', loop: 'codex-reviewer', review: 'codex-reviewer' } }))
      .toEqual({ profiles: [opus, reviewer], defaults: { review: 'codex-reviewer' } })
  })

  it('refuses duplicates, bad fields and unknown types', () => {
    expect(checkAgentConfig({ profiles: [opus, opus] })).toBeNull()
    expect(checkAgentConfig({ profiles: [{ ...opus, id: 'Bad Id' }] })).toBeNull()
    expect(checkAgentConfig({ profiles: [{ ...opus, model: '--yolo' }] })).toBeNull()
    expect(checkAgentConfig({ profiles: [{ ...opus, name: '' }] })).toBeNull()
    expect(checkAgentConfig({ profiles: [opus], defaults: { deploy: 'opus-thinker' } })).toBeNull()
    expect(checkAgentConfig({ profiles: 'x' })).toBeNull()
  })
})

describe('readAgentConfig', () => {
  it('reads back what was written', () => {
    const file = join(DIR, 'nested', 'agent-profiles.json')
    writeAgentConfig(file, { profiles: [opus], defaults: { task: 'opus-thinker' } })
    expect(readAgentConfig(file)).toEqual({ profiles: [opus], defaults: { task: 'opus-thinker' } })
  })

  it('answers an empty config for a missing or broken file', () => {
    expect(readAgentConfig(join(DIR, 'missing.json'))).toEqual({ profiles: [], defaults: {} })
    const broken = join(DIR, 'broken.json')
    writeFileSync(broken, '{ nope')
    expect(readAgentConfig(broken)).toEqual({ profiles: [], defaults: {} })
  })
})
