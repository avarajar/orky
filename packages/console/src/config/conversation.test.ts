import { describe, expect, it } from 'vitest'
import { isCommand, stillSending, type ConversationItem } from './conversation.js'

describe('isCommand', () => {
  it('takes slash commands and leaves paths, long and many-line text as text', () => {
    for (const text of ['/compact', '/kioku:save this', '/review 12']) expect(isCommand(text), text).toBe(true)
    for (const text of ['/Users/demo/shot.png what is wrong?', '/ hello', '/compact\nnow', `/compact ${'x'.repeat(300)}`, 'hi']) expect(isCommand(text), text).toBe(false)
  })
})

describe('stillSending', () => {
  const said = (text: string, at: number) => ({ id: '1', role: 'user', text, at }) as ConversationItem
  it('lets a reply go once the transcript shows it, tabs or not', () => {
    const mine = [{ text: 'if (a)\n\tb()', at: 10_000 }]
    expect(stillSending(mine, [said('if (a)\n  b()', 11_000)], 12_000)).toEqual([])
    expect(stillSending(mine, [said('if (a)\n  b()', 1000)], 12_000)).toEqual(mine)
  })
  it('lets go one the transcript never shows', () => {
    expect(stillSending([{ text: '<div>', at: 0 }], [], 59_000)).toHaveLength(1)
    expect(stillSending([{ text: '<div>', at: 0 }], [], 61_000)).toEqual([])
  })
})
