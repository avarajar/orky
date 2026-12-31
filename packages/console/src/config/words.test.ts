import { describe, expect, it } from 'vitest'
import { ago, dialogOf, fullTitle, gist, isUrl, nameWords, ticketIdOf, toolWords } from './words.js'

describe('gist', () => {
  it('takes the question a message ends on', () => {
    expect(gist('I changed the form.\n\nIt builds. Should I open the pull request?')).toEqual({ text: 'Should I open the pull request?', asks: true })
  })
  it('gives a short first sentence the next one', () => {
    expect(gist('Done. The three tests pass now.')).toEqual({ text: 'Done. The three tests pass now', asks: false })
  })
  it('leaves code and marks out', () => {
    expect(gist('```ts\nconst a = 1?\n```\n**Renamed** the `Card` component everywhere.').text).toBe('Renamed the Card component everywhere')
  })
  it('is empty without a message', () => expect(gist(undefined)).toEqual({ text: '', asks: false }))
})

describe('dialogOf', () => {
  it('reads the whole command above the question', () => {
    const screen = ['old output', '────────────────────', '  Bash command', '', '    pnpm test --run', '    Run the tests', '', '  Do you want to proceed?', '  ❯ 1. Yes'].join('\n')
    expect(dialogOf(screen)).toBe('Bash command\n\n  pnpm test --run\n  Run the tests')
  })
  it('is empty when nothing is asked', () => expect(dialogOf('$ ls\nREADME.md')).toBe(''))
})

describe('small words', () => {
  it('says how long ago', () => {
    const now = 1_000_000_000
    expect([20e3, 5 * 6e4, 3 * 36e5, 30 * 36e5, 5 * 864e5].map(ms => ago(now - ms, now))).toEqual(['now', '5 min', '3 h', 'yesterday', '5 d'])
  })
  it('names a session after its branch', () => expect(nameWords('fix/login_retries')).toBe('Login retries'))
  it('names what a tool does', () => {
    expect(toolWords({ name: 'Read', target: 'app.tsx' })).toBe('Reading app.tsx')
    expect(toolWords({ name: 'mcp__claude_ai_Linear__get_issue' })).toBe('Using Linear get issue')
  })
  it('knows a link without https', () => expect([isUrl('figma.com/file/x'), isUrl('a note')]).toEqual([true, false]))
})

describe('ticket ids', () => {
  it('reads the id from the name, else from the Linear link', () => {
    expect(ticketIdOf('acn-214')).toBe('ACN-214')
    expect(ticketIdOf('fix-login', 'https://linear.app/tidewater/issue/ACN-12/fix-login')).toBe('ACN-12')
    expect(ticketIdOf('fix-login', 'https://github.com/tidewater/acorn/issues/12')).toBe('')
  })
  it('puts it before the title once, and never a pull request', () => {
    expect(fullTitle({ ticket: 'ACN-21', title: 'Save a cart' })).toBe('ACN-21 Save a cart')
    expect(fullTitle({ ticket: 'ACN-21', title: 'ACN-21' })).toBe('ACN-21')
    expect(fullTitle({ ticket: 'ACN-21', title: 'Follow up of ACN-214' })).toBe('ACN-21 Follow up of ACN-214')
    expect(fullTitle({ ticket: 'PR #431', title: 'Group cart lines' })).toBe('Group cart lines')
  })
})
