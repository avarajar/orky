import { describe, expect, it } from 'vitest'
import { parseLineDiff, parseLog, parseStat, parseStatus } from './gitText.js'

describe('parseStat', () => {
  it('reads files and leaves the total out', () => {
    expect(parseStat(' src/pay/retry.ts | 12 +++++++---\n logo.png | Bin 0 -> 120 bytes\n README.md | 2 +-\n 3 files changed, 8 insertions(+), 4 deletions(-)\n')).toEqual([
      { path: 'src/pay/retry.ts', dir: 'src/pay/', name: 'retry.ts', count: '12', plus: 7, minus: 3 },
      { path: 'logo.png', dir: '', name: 'logo.png', count: 'binary', plus: 0, minus: 0 },
      { path: 'README.md', dir: '', name: 'README.md', count: '2', plus: 1, minus: 1 },
    ])
    expect(parseStat('')).toEqual([])
  })
})

describe('parseStatus', () => {
  it('names each mark', () => {
    expect(parseStatus(' M a.ts\nA  b.ts\n?? c/\nUU d.ts\n').map(f => [f.word, f.path])).toEqual([['changed', 'a.ts'], ['added', 'b.ts'], ['new', 'c/'], ['conflict', 'd.ts']])
  })
})

describe('parseLog', () => {
  it('splits the hash from the title', () => {
    expect(parseLog('a1b2c3d feat: retry twice\nnot a commit\n')).toEqual([{ hash: 'a1b2c3d', title: 'feat: retry twice' }])
  })
})

describe('parseLineDiff', () => {
  it('marks what came and went', () => {
    expect(parseLineDiff('- old\n+ new\n… 3 more changed lines')).toEqual([{ mark: '-', text: 'old' }, { mark: '+', text: 'new' }, { mark: '', text: '… 3 more changed lines' }])
  })
})
