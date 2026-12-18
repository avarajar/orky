import { describe, it, expect } from 'vitest'
import type { AgentConfig, AgentProfile, CWDoctor, ModelList } from '@forge-dev/core'
import { defaultProfile, modelOptions, pickHarness, pickModel, profileId, profileSummary, readyProfiles, reviewerHarnesses, startTypeOf } from './models.js'

const cell = (harness: string, status = 'connected', model: string | null = null) => ({ harness, status, model })
const doctor = {
  harnesses: [{ name: 'claude' }, { name: 'codex' }, { name: 'pi' }],
  accounts: [{ name: 'acme', default_harness: 'claude', harnesses: [cell('claude'), cell('codex'), cell('pi', 'not_installed')] }],
} as unknown as CWDoctor
const projects = { app: { harness: 'claude' }, other: {} }

const opus: AgentProfile = { id: 'opus', name: 'Opus thinker', harness: 'claude', model: 'opus' }
const reviewer: AgentProfile = { id: 'reviewer', name: 'Codex reviewer', harness: 'codex', model: 'gpt-6-luna' }
const pi: AgentProfile = { id: 'pi', name: 'Pi', harness: 'pi' }
const config = (defaults: AgentConfig['defaults'] = {}): AgentConfig => ({ profiles: [opus, reviewer, pi], defaults })

describe('pickHarness', () => {
  it('uses the type default profile where the account has its harness', () => {
    expect(pickHarness('review', 'app', 'acme', projects, doctor, config({ review: 'reviewer' }))).toBe('codex')
  })

  it('falls back to the project or account when the profile harness is not installed', () => {
    expect(pickHarness('review', 'other', 'acme', projects, doctor, config({ review: 'pi' }))).toBe('claude')
  })

  it('takes a ready pick over the default profile', () => {
    expect(pickHarness('dev', 'app', 'acme', projects, doctor, config({ task: 'opus' }), 'codex')).toBe('codex')
    expect(pickHarness('dev', 'app', 'acme', projects, doctor, config({ task: 'reviewer' }), 'pi')).toBe('codex')
  })

  it('keeps a loop on Claude Code and works without cw doctor', () => {
    expect(pickHarness('loop', 'app', 'acme', projects, doctor, config())).toBe('claude')
    expect(pickHarness('dev', 'app', 'acme', projects, null, config({ task: 'reviewer' }))).toBe('claude')
  })
})

describe('pickModel', () => {
  it('gives the default profile model only on its own harness', () => {
    const c = config({ review: 'reviewer', task: 'opus', general: 'opus' })
    expect(pickModel('review', 'codex', c)).toBe('gpt-6-luna')
    expect(pickModel('review', 'claude', c)).toBe('')
    expect(pickModel('dev', 'claude', c)).toBe('opus')
    expect(pickModel('loop', 'claude', c)).toBe('')
    expect(pickModel('general', 'claude', c)).toBe('opus')
    expect(pickModel('general', 'codex', config({ general: 'reviewer' }))).toBe('gpt-6-luna')
  })
})

describe('profiles', () => {
  it('finds the default profile of a type', () => {
    expect(defaultProfile('dev', config({ task: 'opus' }))).toBe(opus)
    expect(defaultProfile('review', config({ review: 'gone' }))).toBeUndefined()
  })

  it('lists the profiles ready for the account, Claude Code only for a loop', () => {
    expect(readyProfiles('dev', 'acme', doctor, config()).map(p => p.id)).toEqual(['opus', 'reviewer'])
    expect(readyProfiles('loop', 'acme', doctor, config()).map(p => p.id)).toEqual(['opus'])
    expect(readyProfiles('dev', 'acme', null, config())).toEqual([])
  })

  it('makes a unique id from the name', () => {
    expect(profileId('Codex Revisor ñ', [])).toBe('codex-revisor-n')
    expect(profileId('Opus', ['opus', 'opus-2'])).toBe('opus-3')
    expect(profileId('!!!', [])).toBe('agent')
  })

  it('reads as harness and model', () => {
    expect(profileSummary(reviewer)).toBe('Codex · gpt-6-luna')
    expect(profileSummary(pi)).toBe('Pi · default model')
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
  const oc: AgentProfile = { id: 'oc', name: 'OpenCode', harness: 'opencode' }

  it('lists the ready harnesses other than the author, the review profile first', () => {
    expect(reviewerHarnesses(two, 'acme', 'claude', config())).toEqual(['codex', 'opencode'])
    expect(reviewerHarnesses(two, 'acme', 'claude', { profiles: [oc], defaults: { review: 'oc' } })).toEqual(['opencode', 'codex'])
    expect(reviewerHarnesses(two, 'acme', 'codex', config({ review: 'reviewer' }))).toEqual(['claude', 'opencode'])
  })

  it('has none without cw doctor or another harness', () => {
    expect(reviewerHarnesses(null, 'acme', 'claude', config())).toEqual([])
    expect(reviewerHarnesses(doctor, 'nobody', 'claude', config())).toEqual([])
  })
})
