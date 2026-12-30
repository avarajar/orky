export interface ChangedFile { dir: string; name: string; path: string; count: string; plus: number; minus: number }

const count = (text: string, mark: string) => text.split(mark).length - 1

// the lines of `git diff --stat`; its last line is the total
export function parseStat(output: string): ChangedFile[] {
  return output.split('\n').flatMap((line) => {
    const m = /^\s*(.+?)\s+\|\s+(\d+|Bin.*?)\s*([+-]*)$/.exec(line.trimEnd())
    if (!m) return []
    const path = m[1]
    const cut = path.lastIndexOf('/') + 1
    return [{ path, dir: path.slice(0, cut), name: path.slice(cut), count: m[2].startsWith('Bin') ? 'binary' : m[2], plus: count(m[3], '+'), minus: count(m[3], '-') }]
  })
}

export interface LooseFile { mark: string; word: string; path: string }

const WORD: Record<string, string> = { A: 'added', D: 'deleted', R: 'renamed', C: 'copied', U: 'conflict', '?': 'new' }

// the lines of `git status --short`
export function parseStatus(output: string): LooseFile[] {
  return output.split('\n').filter(l => l.length > 3).map((l) => {
    const mark = l.slice(0, 2).trim()
    return { mark, word: mark.includes('U') ? 'conflict' : WORD[mark[0]] ?? 'changed', path: l.slice(3) }
  })
}

export interface Commit { hash: string; title: string }

// the lines of `git log --oneline`
export function parseLog(output: string): Commit[] {
  return output.split('\n').flatMap((l) => {
    const m = /^([0-9a-f]{4,40})\s+(.*)$/.exec(l.trim())
    return m ? [{ hash: m[1], title: m[2] }] : []
  })
}

export interface DiffLine { mark: '+' | '-' | ''; text: string }

// what someone changed on a ticket, page or pull request: "+ " and "- " lines
export const parseLineDiff = (body: string): DiffLine[] =>
  body.split('\n').map(l => (l.startsWith('+ ') ? { mark: '+', text: l.slice(2) } : l.startsWith('- ') ? { mark: '-', text: l.slice(2) } : { mark: '', text: l }))
