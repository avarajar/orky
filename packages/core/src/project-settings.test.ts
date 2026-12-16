import { describe, it, expect } from 'vitest'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ProjectSettings } from './project-settings.js'

describe('ProjectSettings', () => {
  it("keeps each project's base branch, and forgets it when cleared", () => {
    const file = join(mkdtempSync(join(tmpdir(), 'orky-project-settings-')), 'project-settings.json')
    const settings = new ProjectSettings(file)
    expect(settings.get('triton')).toEqual({ baseBranch: null })
    settings.set('triton', { baseBranch: 'develop' })
    expect(new ProjectSettings(file).get('triton')).toEqual({ baseBranch: 'develop' })
    settings.set('triton', { baseBranch: null })
    expect(JSON.parse(readFileSync(file, 'utf-8'))).toEqual({})
  })
})
