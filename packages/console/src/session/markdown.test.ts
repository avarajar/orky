import { describe, expect, it } from 'vitest'
import { parseInline, parseMarkdown } from './markdown.js'

describe('parseInline', () => {
  it('finds code, bold, named links and bare addresses', () => {
    expect(parseInline('Run `pnpm test`, **now**, see [docs](https://acorn.test/a).')).toEqual([
      { t: 'text', text: 'Run ' }, { t: 'code', text: 'pnpm test' }, { t: 'text', text: ', ' },
      { t: 'bold', kids: [{ t: 'text', text: 'now' }] }, { t: 'text', text: ', see ' },
      { t: 'link', text: 'docs', href: 'https://acorn.test/a' }, { t: 'text', text: '.' },
    ])
    expect(parseInline('At https://acorn.test/x.')).toEqual([
      { t: 'text', text: 'At ' }, { t: 'link', text: 'https://acorn.test/x', href: 'https://acorn.test/x' }, { t: 'text', text: '.' },
    ])
  })
  it('leaves other schemes and markup as text', () => {
    expect(parseInline('[x](javascript:alert(1)) <b>hi</b>')).toEqual([{ t: 'text', text: '[x](javascript:alert(1)) <b>hi</b>' }])
  })
})

describe('parseMarkdown', () => {
  it('splits headings, paragraphs, code, tables and rules', () => {
    expect(parseMarkdown('# Plan\nOne\ntwo\n\n---\n```ts\nconst a = 1\n\nb\n```\n| A | B |\n|---|:-:|\n| 1 | 2 |')).toEqual([
      { t: 'heading', text: 'Plan' }, { t: 'para', text: 'One\ntwo' }, { t: 'code', text: 'const a = 1\n\nb' },
      { t: 'table', rows: [['A', 'B'], ['1', '2']] },
    ])
  })
  it('keeps list numbers, nesting and wrapped lines', () => {
    expect(parseMarkdown('Steps:\n3. one\n   more\n  - inner\n4. two')).toEqual([
      { t: 'para', text: 'Steps:' },
      { t: 'list', start: 3, items: [{ text: 'one more', nested: false }, { text: 'inner', nested: true }, { text: 'two', nested: false }] },
    ])
  })
  it('ends with an open fence and drops quote marks', () => {
    expect(parseMarkdown('> said\n> twice\n```\nleft open')).toEqual([{ t: 'para', text: 'said\ntwice' }, { t: 'code', text: 'left open' }])
    expect(parseMarkdown('')).toEqual([])
  })
})
