import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseChoiceMenu, keysToReach } from './choice-menu.js'

const fixture = (name: string) => readFileSync(join(import.meta.dirname, '__fixtures__/terminal/claude', name), 'utf-8')

describe('parseChoiceMenu', () => {
  it('reads the folder trust question and its unnumbered options', () => {
    expect(parseChoiceMenu(fixture('trust-menu.txt'))).toEqual({
      question: 'Quick safety check: Is this a project you created or one you trust?',
      options: [
        { index: 0, label: 'No, exit' },
        { index: 1, label: 'Yes, I trust this folder' },
      ],
      selected: 0,
      multi: false,
    })
  })

  it("reads Claude's question with numbered options, their details and the typed answer", () => {
    expect(parseChoiceMenu(fixture('ask-question.txt'))).toEqual({
      question: 'Which colour do you prefer?',
      options: [
        { index: 0, label: 'Red', detail: 'Choose red' },
        { index: 1, label: 'Green', detail: 'Choose green' },
        { index: 2, label: 'Blue', detail: 'Choose blue' },
        { index: 3, label: 'Type something else', typed: true },
      ],
      selected: 0,
      multi: false,
    })
  })

  it('follows the selection when it moves', () => {
    const moved = fixture('trust-menu.txt').replace(' ❯ No, exit', '   No, exit').replace('   Yes, I trust', ' ❯ Yes, I trust')
    expect(parseChoiceMenu(moved)?.selected).toBe(1)
    const third = fixture('ask-question.txt').replace('  ❯ 1. Red', '    1. Red').replace('    3. Blue', '  ❯ 3. Blue')
    const menu = parseChoiceMenu(third)
    expect(menu?.selected).toBe(2)
    expect(menu?.options.map(o => o.label)).toEqual(['Red', 'Green', 'Blue', 'Type something else'])
  })

  it('is null without a menu footer, so the prompt box is never read as one', () => {
    expect(parseChoiceMenu('❯ Try "fix typecheck errors"\n')).toBeNull()
    expect(parseChoiceMenu(fixture('ask-question.txt').replace('↑/↓ to navigate · enter to select · esc to cancel', ''))).toBeNull()
  })

  it('marks a menu of checkboxes as multi', () => {
    const multi = [
      '  Which ones?',
      '  ❯ 1. [ ] Red',
      '    2. [ ] Green',
      '',
      '  ↑/↓ to navigate · space to toggle · enter to select · esc to cancel',
    ].join('\n')
    expect(parseChoiceMenu(multi)?.multi).toBe(true)
  })
})

describe('keysToReach', () => {
  it('moves down or up one row per key', () => {
    expect(keysToReach(0, 2)).toBe('\x1b[B\x1b[B')
    expect(keysToReach(3, 1)).toBe('\x1b[A\x1b[A')
    expect(keysToReach(1, 1)).toBe('')
  })
})
