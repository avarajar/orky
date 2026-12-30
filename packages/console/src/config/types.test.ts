import { describe, expect, it } from 'vitest'
import type { CWSession } from '@forge-dev/core'
import { projectHue, sessionLabel } from './types.js'

describe('projectHue', () => {
  it('gives a project the same hue every time, from the six project tokens', () => {
    expect(projectHue('atlas-web')).toBe(projectHue('atlas-web'))
    for (const name of ['atlas-web', 'pulse-api', 'ledger', 'notes-app', '']) expect(projectHue(name)).toMatch(/^var\(--project-[1-6]\)$/)
  })
})

describe('sessionLabel for general sessions', () => {
  const general = (extra: Partial<CWSession>): CWSession => ({
    project: '__general', type: 'general', account: 'monoku', worktree: '', notes: '', status: 'active', created: '', last_opened: '', opens: 0, ...extra,
  })
  it('reads by its name, else by what it was first asked, else by its account', () => {
    expect(sessionLabel(general({ task: 'Shorts' , firstPrompt: 'Sort out the script' }))).toBe('Shorts')
    expect(sessionLabel(general({ firstPrompt: 'Sort out the script' }))).toBe('Sort out the script')
    expect(sessionLabel(general({}))).toBe('General (monoku)')
  })
})
