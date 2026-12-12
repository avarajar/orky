import { describe, it, expect, afterAll } from 'vitest'
import { mkdirSync, rmSync, writeFileSync, appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { readConversation, lastAgentText, claudeTranscriptPath, CONVERSATION_TAIL_BYTES } from './conversation.js'

const FIXTURE = join(import.meta.dirname, '__fixtures__', 'transcripts', 'session.jsonl')
const TMP = join(import.meta.dirname, '../.test-conversation')

afterAll(() => rmSync(TMP, { recursive: true, force: true }))

describe('readConversation', () => {
  it('reads user and agent text and tool pointers in order', async () => {
    const result = await readConversation(FIXTURE)
    expect(result).not.toBeNull()
    expect(result!.items.map(i => [i.role, i.text ?? `${i.tool} ${i.target ?? ''}`.trim()])).toEqual([
      ['user', 'Add a dark mode toggle to the settings page'],
      ['agent', 'I will look at the settings page first.'],
      ['tool', 'Read Settings.tsx'],
      ['tool', 'Bash pnpm test'],
      ['agent', 'Should the toggle follow the system theme by default?'],
      ['user', 'Yes, follow the system.'],
    ])
    expect(result!.items[0]).toEqual({ id: 'u-001:0', role: 'user', text: 'Add a dark mode toggle to the settings page', at: Date.parse('2026-12-11T10:00:01.000Z') })
    expect(result!.cursor).toBe('u-010:0')
  })

  it('skips tool results, thinking, meta and system entries', async () => {
    const result = await readConversation(FIXTURE)
    const all = JSON.stringify(result)
    expect(all).not.toContain('secret plan')
    expect(all).not.toContain('PASS 12 tests')
    expect(all).not.toContain('export function')
    expect(all).not.toContain('system-reminder')
    expect(all).not.toContain('task-notification')
    expect(all).not.toContain('compacting')
  })

  it('returns only newer items after a cursor, and every item for an unknown one', async () => {
    const after = await readConversation(FIXTURE, { after: 'u-006:0' })
    expect(after!.items.map(i => i.id)).toEqual(['u-009:0', 'u-010:0'])
    expect(after!.cursor).toBe('u-010:0')
    const none = await readConversation(FIXTURE, { after: 'u-010:0' })
    expect(none!.items).toEqual([])
    expect(none!.cursor).toBe('u-010:0')
    const unknown = await readConversation(FIXTURE, { after: 'gone' })
    expect(unknown!.items).toHaveLength(6)
  })

  it('keeps the newest items up to the limit', async () => {
    const result = await readConversation(FIXTURE, { limit: 2 })
    expect(result!.items.map(i => i.id)).toEqual(['u-009:0', 'u-010:0'])
  })

  it('reads the tail of a file over 4 MiB', async () => {
    mkdirSync(TMP, { recursive: true })
    const big = join(TMP, 'big.jsonl')
    const filler = JSON.stringify({ type: 'user', uuid: 'old', message: { role: 'user', content: 'x'.repeat(1024) } }) + '\n'
    writeFileSync(big, filler.repeat(Math.ceil((CONVERSATION_TAIL_BYTES + 1024) / filler.length)))
    appendFileSync(big, JSON.stringify({ type: 'assistant', uuid: 'last', timestamp: '2026-12-11T10:00:00.000Z', message: { content: [{ type: 'text', text: 'the end' }] } }) + '\n')
    const result = await readConversation(big, { limit: 1 })
    expect(result!.items).toEqual([{ id: 'last:0', role: 'agent', text: 'the end', at: Date.parse('2026-12-11T10:00:00.000Z') }])
  })

  it('answers null for a missing file', async () => {
    expect(await readConversation(join(TMP, 'nope.jsonl'))).toBeNull()
  })
})

describe('lastAgentText', () => {
  it('is the agent\'s last words, null when it has said nothing', async () => {
    const result = await readConversation(FIXTURE)
    expect(lastAgentText(result!.items)).toBe('Should the toggle follow the system theme by default?')
    expect(lastAgentText(result!.items.filter(i => i.role !== 'agent'))).toBeNull()
  })
})

describe('claudeTranscriptPath', () => {
  it('is where Claude Code keeps a session started in a folder', () => {
    expect(claudeTranscriptPath('/c', '/Users/user/my.project', '0b0c3a3e-0000-4000-8000-000000000001'))
      .toBe('/c/projects/-Users-user-my-project/0b0c3a3e-0000-4000-8000-000000000001.jsonl')
    expect(claudeTranscriptPath('/c', '/Users/user/project', '../../etc/passwd')).toBeNull()
    expect(claudeTranscriptPath('/c', '', 'abc')).toBeNull()
  })
})
