import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { TerminalScreen } from './terminal-screen.js'
import { parsePermissionPrompt, optionFor } from './permission-prompt.js'

const fixture = async (name: string) => {
  const screen = new TerminalScreen()
  screen.write(readFileSync(join(import.meta.dirname, '__fixtures__', 'terminal', 'claude', name), 'utf8'))
  const text = await screen.read()
  screen.dispose()
  return text
}

describe('parsePermissionPrompt', () => {
  it('reads the question and the options of Claude Code\'s permission dialog, wrapped lines joined', async () => {
    const prompt = parsePermissionPrompt(await fixture('permission.ansi'))
    expect(prompt).not.toBeNull()
    expect(prompt!.question).toBe('Do you want to proceed?')
    expect(prompt!.options.map(o => o.key)).toEqual(['1', '2', '3'])
    expect(prompt!.options[0].label).toBe('Yes')
    expect(prompt!.options[1].label).toMatch(/^Yes, and always allow access to \/private\/tmp\/.*\/scratchpad\/capture\/work from this project$/)
    expect(prompt!.options[1].label).not.toContain('  ')
    expect(prompt!.options[2].label).toBe('No')
  })

  it('finds no prompt on a screen without one', async () => {
    expect(parsePermissionPrompt(await fixture('turn-done.ansi'))).toBeNull()
    expect(parsePermissionPrompt(await fixture('working.ansi'))).toBeNull()
    expect(parsePermissionPrompt('')).toBeNull()
    // a question the agent wrote in its answer, with no numbered options under it
    expect(parsePermissionPrompt('⏺ Do you want to keep the old API?\n\n> ')).toBeNull()
  })

  it('reads the last prompt when an older one is still in the scrollback', () => {
    const screen = [
      ' Do you want to make this edit to a.ts?',
      ' ❯ 1. Yes',
      '   2. No',
      '⏺ Update(a.ts)',
      ' Do you want to proceed?',
      ' ❯ 1. Yes',
      "   2. Yes, and don't ask again for pnpm test commands in /Users/user/project",
      '   3. No, and tell Claude what to do differently (esc)',
    ].join('\n')
    const prompt = parsePermissionPrompt(screen)!
    expect(prompt.question).toBe('Do you want to proceed?')
    expect(prompt.options.map(o => o.label)).toEqual([
      'Yes',
      "Yes, and don't ask again for pnpm test commands in /Users/user/project",
      'No, and tell Claude what to do differently (esc)',
    ])
  })
})

describe('optionFor', () => {
  it('picks Yes, Yes and… and No', async () => {
    const { options } = parsePermissionPrompt(await fixture('permission.ansi'))!
    expect(optionFor('allow', options)?.key).toBe('1')
    expect(optionFor('allow-session', options)?.key).toBe('2')
    expect(optionFor('deny', options)?.key).toBe('3')
  })

  it('finds nothing when the prompt has no such option', () => {
    const options = [{ key: '1', label: 'Yes' }, { key: '2', label: 'No' }]
    expect(optionFor('allow-session', options)).toBeNull()
    expect(optionFor('allow', [])).toBeNull()
  })
})
