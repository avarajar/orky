import { describe, it, expect } from 'vitest'
import { changedOnly, HEAVY_TOKENS, heavyLine, initialText, isNotionUrl, lineDiff, readAgo, startFrom, tokenLine, type ScopeView } from './startInstructions.js'

const view = (over: Partial<ScopeView>): ScopeView => ({ scope: { kind: 'account', name: 'a' }, config: null, inherits: null, legacy: [], file: '', composed: '', ...over })

describe('start instructions config', () => {
  it('diffs by line', () => {
    expect(lineDiff('a\nb\nc', 'a\nx\nc')).toEqual([
      { kind: 'same', text: 'a' }, { kind: 'del', text: 'b' }, { kind: 'add', text: 'x' }, { kind: 'same', text: 'c' },
    ])
    expect(lineDiff('', 'new')).toEqual([{ kind: 'add', text: 'new' }])
  })

  it('folds unchanged lines far from a change', () => {
    const before = Array.from({ length: 10 }, (_, i) => `l${i}`).join('\n')
    const after = before.replace('l5', 'L5')
    const out = changedOnly(lineDiff(before, after))
    expect(out[0]).toEqual({ kind: 'gap', count: 3 })
    expect(out.at(-1)).toEqual({ kind: 'gap', count: 2 })
  })

  it('says how long ago a page was read', () => {
    const now = Date.parse('2026-12-15T12:00:00Z')
    expect(readAgo(undefined, now)).toBe('not read yet')
    expect(readAgo('2026-12-15T11:30:00Z', now)).toBe('read 30 min ago')
    expect(readAgo('2026-12-12T12:00:00Z', now)).toBe('read 3 days ago')
  })

  it('counts tokens roughly', () => {
    expect(tokenLine('')).toBe('Sessions get nothing extra at start.')
    expect(tokenLine('x'.repeat(8000))).toBe('Every new session gets about 2.0k tokens of this.')
  })

  it('prefills from work_init.md until something is saved', () => {
    expect(initialText(view({ legacy: [{ name: 'work_init.md', text: 'merge train' }] }))).toBe('merge train')
    expect(initialText(view({ config: { text: 'mine', links: [] }, legacy: [{ name: 'work_init.md', text: 'merge train' }] }))).toBe('mine')
  })

  it('starts a project from its account without snapshots', () => {
    expect(startFrom({ text: 't', links: [{ url: 'https://www.notion.so/x', title: 'X', snapshot: 's' }] })).toEqual({ text: 't', links: [{ url: 'https://www.notion.so/x', title: 'X' }] })
  })

  it('knows Notion links', () => {
    expect(isNotionUrl(' https://acme.notion.site/p ')).toBe(true)
    expect(isNotionUrl('https://example.com')).toBe(false)
  })
})

describe('heavyLine', () => {
  it('warns once what every session gets passes about 4k tokens', () => {
    expect(HEAVY_TOKENS).toBe(4000)
    expect(heavyLine('x'.repeat(4 * 4000))).toBeNull()
    expect(heavyLine('x'.repeat(4 * 14_400))).toBe('That is heavy for every session: about 14.4k tokens before it starts. Put the rules a session needs in the text and leave long pages out.')
  })
})
