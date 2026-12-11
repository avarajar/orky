import { describe, it, expect } from 'vitest'
import type { CWDoctor, ModelList } from '@forge-dev/core'
import { modelOptions, pickHarness, pickModel, reviewerHarnesses, startTypeOf } from './models.js'

const cell = (harness: string, status = 'connected', model: string | null = null) => ({ harness, status, model })
const doctor = {
  harnesses: [{ name: 'claude' }, { name: 'codex' }, { name: 'pi' }],
  accounts: [{ name: 'acme', default_harness: 'claude', harnesses: [cell('claude'), cell('codex'), cell('pi', 'not_installed')] }],
} as unknown as CWDoctor
const projects = { app: { harness: 'claude' }, other: {} }

describe('pickHarness', () => {
  it('uses the type default where the account has that harness', () => {
    expect(pickHarness('review', 'app', 'acme', projects, doctor, { review: { harness: 'codex' } })).toBe('codex')
  })

  it('falls back to the project or account when the default is not installed', () => {
    expect(pickHarness('review', 'other', 'acme', projects, doctor, { review: { harness: 'pi' } })).toBe('claude')
  })

  it('takes a ready pick over the saved default', () => {
    expect(pickHarness('dev', 'app', 'acme', projects, doctor, { task: { harness: 'claude' } }, 'codex')).toBe('codex')
    expect(pickHarness('dev', 'app', 'acme', projects, doctor, { task: { harness: 'codex' } }, 'pi')).toBe('codex')
  })

  it('keeps a loop on Claude Code and works without cw doctor', () => {
    expect(pickHarness('loop', 'app', 'acme', projects, doctor, { loop: { harness: 'codex' } })).toBe('claude')
    expect(pickHarness('dev', 'app', 'acme', projects, null, { task: { harness: 'codex' } })).toBe('claude')
  })
})

describe('pickModel', () => {
  it('gives the saved model only on the harness it was saved with', () => {
    const defaults = { review: { harness: 'codex', model: 'gpt-6-luna' }, task: { model: 'opus' } }
    expect(pickModel('review', 'codex', defaults)).toBe('gpt-6-luna')
    expect(pickModel('review', 'claude', defaults)).toBe('')
    expect(pickModel('dev', 'claude', defaults)).toBe('opus')
    expect(pickModel('general', 'claude', defaults)).toBe('')
  })
})

describe('modelOptions', () => {
  const list: ModelList = { harness: 'codex', source: 'live', detail: null, models: [{ id: 'gpt-6-luna', label: 'GPT-6-Luna', isDefault: true }, { id: 'gpt-5.6', label: 'GPT-5.6' }] }

  it('puts Default first, named after the account model or the harness default', () => {
    expect(modelOptions(list, null)[0]).toEqual({ value: '', label: 'Default · GPT-6-Luna' })
    expect(modelOptions(list, 'o9')[0]).toEqual({ value: '', label: 'Default · o9' })
    expect(modelOptions(null, null)).toEqual([{ value: '', label: 'Default' }])
    expect(modelOptions(list, null).map(o => o.value)).toEqual(['', 'gpt-6-luna', 'gpt-5.6'])
  })

})

describe('startTypeOf', () => {
  it('saves a dev task under task', () => {
    expect(startTypeOf('dev')).toBe('task')
    expect(startTypeOf('review')).toBe('review')
  })
})

describe('reviewerHarnesses', () => {
  const two = {
    harnesses: [{ name: 'claude' }, { name: 'codex' }, { name: 'opencode' }, { name: 'pi' }],
    accounts: [{ name: 'acme', harnesses: [cell('claude'), cell('codex'), cell('opencode'), cell('pi', 'not_logged_in')] }],
  } as unknown as CWDoctor

  it('lists the ready harnesses other than the author, the review default first', () => {
    expect(reviewerHarnesses(two, 'acme', 'claude', {})).toEqual(['codex', 'opencode'])
    expect(reviewerHarnesses(two, 'acme', 'claude', { review: { harness: 'opencode' } })).toEqual(['opencode', 'codex'])
    expect(reviewerHarnesses(two, 'acme', 'codex', { review: { harness: 'codex' } })).toEqual(['claude', 'opencode'])
  })

  it('has none without cw doctor or another harness', () => {
    expect(reviewerHarnesses(null, 'acme', 'claude', {})).toEqual([])
    expect(reviewerHarnesses(doctor, 'nobody', 'claude', {})).toEqual([])
  })
})
