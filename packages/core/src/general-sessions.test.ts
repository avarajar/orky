import { describe, it, expect, afterAll } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { GeneralSessions } from './general-sessions.js'
import type { CWSession } from './cw-types.js'

const dir = mkdtempSync(join(tmpdir(), 'forge-general-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const session = (created: string): CWSession => ({
  project: '__general', type: 'general', account: 'monoku', workflow: '', worktree: '/tmp', notes: '',
  status: 'active', created, last_opened: created, opens: 0, sessionDir: 'general-monoku-1',
})

describe('GeneralSessions', () => {
  it('survives a restart through its file', () => {
    const file = join(dir, 'kept.json')
    const s = session(new Date().toISOString())
    new GeneralSessions(file).remember('__general::general-monoku-1', s)
    expect(new GeneralSessions(file).get('__general::general-monoku-1')).toEqual(s)
  })

  it('forgets a closed session on disk too', () => {
    const file = join(dir, 'forgotten.json')
    const store = new GeneralSessions(file)
    store.remember('k', session(new Date().toISOString()))
    store.forget('k')
    expect(new GeneralSessions(file).get('k')).toBeUndefined()
  })

  it('keeps the MCPs a session starts without, and drops the list when it is empty', () => {
    const file = join(dir, 'mcps.json')
    const store = new GeneralSessions(file)
    store.remember('k', session(new Date().toISOString()))
    expect(store.setDisabledMcps('k', ['mcp__claude_ai_Gmail'])).toBe(true)
    expect(new GeneralSessions(file).get('k')?.disabledMcps).toEqual(['mcp__claude_ai_Gmail'])
    store.setDisabledMcps('k', [])
    expect(new GeneralSessions(file).get('k')?.disabledMcps).toBeUndefined()
    expect(store.setDisabledMcps('missing', [])).toBe(false)
  })

  it('drops sessions older than a week when loading', () => {
    const file = join(dir, 'old.json')
    writeFileSync(file, JSON.stringify({ old: session('2026-01-01T00:00:00Z'), fresh: session('2026-09-20T00:00:00Z') }))
    const store = new GeneralSessions(file, Date.parse('2026-09-23T00:00:00Z'))
    expect(store.get('old')).toBeUndefined()
    expect(store.get('fresh')).toBeDefined()
  })

  it('keeps the conversation and the first prompt its hooks report', () => {
    const file = join(dir, 'hooks.json')
    const store = new GeneralSessions(file)
    store.remember('k', session(new Date().toISOString()))
    store.noteHook('k', { name: 'SessionStart', sessionId: 'c1', source: 'startup', transcriptPath: '/t/c1.jsonl' })
    store.noteHook('k', { name: 'UserPromptSubmit', sessionId: 'c1', prompt: 'Sort out the shorts script' })
    store.noteHook('k', { name: 'UserPromptSubmit', sessionId: 'c1', prompt: 'and another thing' })
    // /clear starts another conversation, which a relaunch should resume
    store.noteHook('k', { name: 'SessionStart', sessionId: 'c2', source: 'clear', transcriptPath: '/t/c2.jsonl' })
    store.noteHook('missing', { name: 'SessionStart', sessionId: 'x' })
    expect(new GeneralSessions(file).get('k')).toMatchObject({ harness_session_id: 'c2', transcriptPath: '/t/c2.jsonl', firstPrompt: 'Sort out the shorts script' })
    expect(store.get('missing')).toBeUndefined()
  })

  it('ignores an unreadable file', () => {
    const file = join(dir, 'broken.json')
    writeFileSync(file, '{')
    expect(new GeneralSessions(file).get('k')).toBeUndefined()
  })

  it('list returns remembered sessions and drops expired ones', () => {
    const file = join(dir, 'listed.json')
    const fresh = session(new Date().toISOString())
    const old = session(new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString())
    writeFileSync(file, JSON.stringify({ 'a::fresh': { ...fresh, project: 'a' }, 'b::old': { ...old, project: 'b' } }))
    const store = new GeneralSessions(file)
    expect(store.list().map((s) => s.project)).toEqual(['a'])
    expect(store.list('b')).toEqual([])
    expect(store.list('a')).toHaveLength(1)
  })
})
