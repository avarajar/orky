import { describe, expect, it } from 'vitest'
import { contextNote, markText, matchCommands, rowsOf, stepsLine, stepText } from './conversation.js'
import { type ConversationItem } from '../config/conversation.js'

const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m).getTime()
const now = at(12, 15)
const said = (id: string, when: number | null, role: 'user' | 'agent' = 'agent'): ConversationItem => ({ id, role, text: id, at: when })
const tool = (id: string, when: number | null, name = 'Read', target?: string): ConversationItem => ({ id, role: 'tool', tool: name, target, at: when })

describe('rowsOf', () => {
  it('folds steps and marks days and long silences', () => {
    const rows = rowsOf([said('a', at(11, 9), 'user'), tool('b', at(11, 9, 1)), tool('c', at(11, 9, 2)), said('d', at(11, 9, 3)), said('e', at(11, 12), 'user'), said('f', at(12, 8), 'user')], now)
    expect(rows.map(r => (r.kind === 'mark' ? r.text : r.kind === 'steps' ? r.items.length : r.id))).toEqual(
      ['Yesterday, 09:00', 'a', 2, 'd', 'Yesterday, 12:00', 'e', 'Today, 08:00', 'f'])
  })
  it('needs no times', () => {
    expect(rowsOf([said('a', null), tool('b', null)], now).map(r => r.kind)).toEqual(['said', 'steps'])
  })
})

describe('words', () => {
  it('names the day', () => {
    expect(markText(at(1, 14, 5), now)).toBe('1 Dec, 14:05')
    expect(markText(new Date(2025, 0, 2, 9).getTime(), now)).toBe('2 Jan 2025, 09:00')
  })
  it('says what a tool did', () => {
    expect(stepText('Bash', 'pnpm test')).toBe('Ran pnpm test')
    expect(stepText('mcp__claude_ai_Linear__get_issue')).toBe('Linear, get issue')
  })
  it('folds steps into one line', () => {
    const steps = [tool('a', null), tool('b', null, 'Bash', 'ls')]
    expect(stepsLine(steps, false)).toBe('2 steps, last: Ran ls')
    expect(stepsLine(steps, true)).toBe('Ran ls, step 2')
    expect(stepsLine([steps[1]], false)).toBe('Ran ls')
  })
  it('warns only near compaction', () => {
    expect(contextNote(null)).toBeNull()
    expect(contextNote(69)).toBeNull()
    expect(contextNote(74.4)).toContain('74% full. It compacts at 80%')
    expect(contextNote(83)).toContain('compacts soon')
  })
})

describe('matchCommands', () => {
  const commands = [{ name: '/compact', about: '' }, { name: '/kioku:compare', about: '' }, { name: '/clear', about: '' }, { name: '/clear', about: 'twice' }]
  it('puts names that start with it first, once each', () => {
    expect(matchCommands('/com', commands).map(c => c.name)).toEqual(['/compact', '/kioku:compare'])
    expect(matchCommands('/', commands)).toHaveLength(3)
  })
  it('stops once the command has words after it', () => {
    expect(matchCommands('/compact now', commands)).toEqual([])
    expect(matchCommands('hello', commands)).toEqual([])
  })
})
