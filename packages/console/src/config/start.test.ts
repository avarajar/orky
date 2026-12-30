import { describe, expect, it } from 'vitest'
import type { HarnessesResponse } from '../hooks/useHarnesses.js'
import { kindOf, pullRequestOf, startBody, startChecks, startHint, takenDir, taskFrom, type StartPlan, projectOfLink } from './start.js'

const LINEAR = 'https://linear.app/acorn/issue/ACO-12/retry-the-login'
const PR = 'https://github.com/acorn/web/pull/42'
const plan: StartPlan = { project: 'acorn', harness: 'claude', model: '', skips: true }

const cell = (harness: string, status: string, detail: string | null = null) => ({ harness, status, detail })
const response = (claude = 'ok', codex = 'ok', tokens = { linear: false, notion: false }) => ({
  available: true,
  doctor: { harnesses: [{ name: 'claude' }, { name: 'codex' }], accounts: [{ name: 'studio', harnesses: [cell('claude', claude), cell('codex', codex, codex === 'not_installed' ? 'Run npm i -g codex' : null)] }] },
  capabilities: { claude: ['mcp', 'skip_permissions'], codex: [] },
  contextTokens: tokens,
}) as unknown as HarnessesResponse

describe('kindOf', () => {
  it('reads a pull request, a ticket or plain words', () => {
    expect(kindOf({ text: PR })).toBe('review')
    expect(kindOf({ text: '#42' })).toBe('review')
    expect(kindOf({ text: LINEAR })).toBe('dev')
    expect(kindOf({ text: 'why is the login slow' })).toBe('general')
    expect(kindOf({ text: '42' })).toBe('general')
  })
  it('lets a pick win', () => expect(kindOf({ text: PR, kind: 'dev' })).toBe('dev'))
})

describe('taskFrom', () => {
  it('keeps a lone name or link as it is', () => {
    expect(taskFrom('fix-auth')).toEqual({ task: 'fix-auth' })
    expect(taskFrom(` ${LINEAR} `)).toEqual({ task: LINEAR })
  })
  it('names a branch by the first words and keeps them all as the description', () => {
    expect(taskFrom('Arregla el botón de inicio de sesión')).toEqual({ task: 'arregla-el-boton-de-inicio', description: 'Arregla el botón de inicio de sesión' })
    expect(taskFrom('¿?  !')).toEqual({ task: 'task', description: '¿?  !' })
  })
  it('splits a ticket from what follows it', () => {
    expect(taskFrom(`${LINEAR} only the header`)).toEqual({ task: LINEAR, description: 'only the header' })
    expect(taskFrom('ACO-12 only the header')).toEqual({ task: 'ACO-12', description: 'only the header' })
  })
  it('takes its own name', () => expect(taskFrom('Retry twice', 'login')).toEqual({ task: 'login', description: 'Retry twice' }))
})

describe('pullRequestOf', () => {
  it('reads a number or a link', () => {
    expect(pullRequestOf('#42')).toBe('42')
    expect(pullRequestOf(`${PR}/files?w=1`)).toBe(PR)
    expect(pullRequestOf('fix the login')).toBeNull()
  })
})

describe('startBody', () => {
  it('sends only what the kind takes', () => {
    const d = { text: 'Fix the login', base: 'origin/dev', workflow: 'bugfix', every: '5m' }
    expect(startBody(d, 'dev', 'studio', plan, ['mcp__slack'])).toEqual({
      type: 'dev', account: 'studio', project: 'acorn', harness: 'claude', skipPermissions: true, disabledMcps: ['mcp__slack'],
      task: 'fix-the-login', description: 'Fix the login', base: 'dev', workflow: 'bugfix',
    })
    expect(startBody(d, 'loop', 'studio', { ...plan, model: 'opus' }, [])).toEqual({
      type: 'loop', account: 'studio', project: 'acorn', harness: 'claude', model: 'opus', skipPermissions: true, loopPrompt: 'Fix the login', loopInterval: '5m',
    })
  })
  it('never skips permissions where the harness cannot', () => {
    expect(startBody({ text: 'hi' }, 'general', 'studio', { ...plan, project: '', skips: false }, [])).toEqual({ type: 'general', account: 'studio', harness: 'claude', description: 'hi' })
  })
})

describe('startChecks', () => {
  const ids = (d: Parameters<typeof startChecks>[0], c: Partial<Parameters<typeof startChecks>[1]>) =>
    startChecks(d, { kind: 'general', account: 'studio', harness: 'claude', response: response(), ...c }).map(x => [x.id, x.fixes])

  it('says nothing when it can start, or while the harnesses are unknown', () => {
    expect(ids({ text: 'hi' }, {})).toEqual([])
    expect(ids({ text: 'hi' }, { harness: 'codex', response: null })).toEqual([])
  })
  it('offers a way out of a harness that is missing or not signed in', () => {
    expect(ids({ text: 'hi' }, { harness: 'codex', response: response('ok', 'not_installed') })).toEqual([['missing', ['claude', 'accounts']]])
    expect(ids({ text: 'hi' }, { harness: 'codex', response: response('ok', 'not_logged_in') })).toEqual([['signin', ['connect', 'claude']]])
    expect(ids({ text: 'hi' }, { response: response('not_logged_in') })).toEqual([['signin', ['connect']]])
  })
  it('keeps loops on Claude Code and checks how often', () => {
    expect(ids({ text: 'x' }, { kind: 'loop', harness: 'codex' })).toEqual([['loop', ['claude']]])
    expect(ids({ text: 'x', every: 'often' }, { kind: 'loop' })).toEqual([['every', []]])
    expect(ids({ text: 'x', every: '45m' }, { kind: 'loop' })).toEqual([])
  })
  it('stops for a ticket nobody can read until you say so', () => {
    expect(ids({ text: LINEAR }, { kind: 'dev', harness: 'codex' })).toEqual([['ticket', ['claude', 'anyway']]])
    expect(ids({ text: LINEAR, noTicket: true }, { kind: 'dev', harness: 'codex' })).toEqual([])
    expect(ids({ text: LINEAR }, { kind: 'dev', harness: 'codex', response: response('ok', 'ok', { linear: true, notion: false }) })).toEqual([])
    expect(ids({ text: LINEAR }, { kind: 'dev' })).toEqual([])
    expect(ids({ text: `${LINEAR} only the header` }, { kind: 'dev', harness: 'codex' })).toEqual([['ticket', ['claude', 'anyway']]])
    expect(ids({ text: 'only the header', name: LINEAR }, { kind: 'dev', harness: 'codex' })).toEqual([['ticket', ['claude', 'anyway']]])
  })
  it('needs a pull request for a review and an account for anything', () => {
    expect(ids({ text: 'the login one' }, { kind: 'review' })).toEqual([['review', []]])
    expect(ids({ text: '' }, { kind: 'review' })).toEqual([])
    expect(ids({ text: 'hi' }, { account: '' })).toEqual([['account', ['accounts']]])
  })
})

describe('startHint', () => {
  it('says what the text becomes', () => {
    expect(startHint({ text: 'Fix the login' }, 'dev', true)).toBe('On branch task/fix-the-login')
    expect(startHint({ text: LINEAR }, 'dev', true)).toBe('The ticket goes into its notes first')
    expect(startHint({ text: '' }, 'general', false)).toBe('Pick a project for the other kinds')
  })
})

describe('takenDir', () => {
  it('finds the session the server says is there', () => {
    expect(takenDir('Session "ACO-12" already exists for acorn. Pick a different name.', 'dev')).toBe('task-ACO-12')
    expect(takenDir('Session "42" already exists for acorn.', 'review')).toBe('review-pr-42')
    expect(takenDir('Unknown branch', 'dev')).toBeNull()
  })
})

describe('projectOfLink', () => {
  const repos = { lighthouse: 'https://github.com/Example/lighthouse', acorn: 'https://github.com/example/acorn' }
  it('finds the project by the repository of a pull request', () => {
    expect(projectOfLink('https://github.com/example/lighthouse/pull/95/files', repos)).toBe('lighthouse')
  })
  it('stays quiet for another repository, a number or a ticket', () => {
    for (const text of ['https://github.com/example/other/pull/3', '#95', 'https://linear.app/example/issue/ACN-1', '']) expect(projectOfLink(text, repos)).toBeNull()
  })
})
