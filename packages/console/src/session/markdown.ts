// Just enough Markdown for what agents write, as data: session/Prose.tsx draws it as nodes, so no text is ever read as HTML.

export type Inline = { t: 'text'; text: string } | { t: 'code'; text: string } | { t: 'bold'; kids: Inline[] } | { t: 'link'; text: string; href: string }
export type Block =
  | { t: 'code'; text: string }
  | { t: 'table'; rows: string[][] }
  | { t: 'heading'; text: string }
  | { t: 'para'; text: string }
  | { t: 'list'; start: number | null; items: Array<{ text: string; nested: boolean }> }

const INLINE = /`([^`\n]+)`|\*\*([^*\n]+)\*\*|\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)|(https?:\/\/[^\s)<>"'`]+[^\s)<>"'`.,;:])/g

export function parseInline(text: string): Inline[] {
  const out: Inline[] = []
  let at = 0
  for (const m of text.matchAll(INLINE)) {
    if (m.index > at) out.push({ t: 'text', text: text.slice(at, m.index) })
    at = m.index + m[0].length
    if (m[1]) out.push({ t: 'code', text: m[1] })
    else if (m[2]) out.push({ t: 'bold', kids: parseInline(m[2]) })
    else out.push({ t: 'link', text: m[3] ?? m[5], href: m[4] ?? m[5] })
  }
  if (at < text.length) out.push({ t: 'text', text: text.slice(at) })
  return out
}

const FENCE = /^\s*```/
const ROW = /^\s*\|.*\|\s*$/
const RULE = /^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/
const HEADING = /^#{1,6}\s+(.*)$/
const ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/

export function parseMarkdown(text: string): Block[] {
  const lines = text.split('\n')
  const out: Block[] = []
  let i = 0
  const takeWhile = (test: (line: string) => boolean): string[] => {
    const from = i
    while (i < lines.length && test(lines[i])) i++
    return lines.slice(from, i)
  }
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) { i++; continue }
    if (FENCE.test(line)) {
      i++
      out.push({ t: 'code', text: takeWhile(l => !FENCE.test(l)).join('\n') })
      i++
      continue
    }
    if (ROW.test(line)) {
      const rows = takeWhile(l => ROW.test(l)).filter(l => !/^[\s|:-]+$/.test(l))
      out.push({ t: 'table', rows: rows.map(l => l.trim().slice(1, -1).split('|').map(c => c.trim())) })
      continue
    }
    const heading = HEADING.exec(line)
    if (heading) { out.push({ t: 'heading', text: heading[1] }); i++; continue }
    if (RULE.test(line)) { i++; continue }
    const first = ITEM.exec(line)
    if (first) {
      const items: Array<{ text: string; nested: boolean }> = []
      for (const l of takeWhile(x => Boolean(x.trim()) && (ITEM.test(x) || /^\s{2,}/.test(x)))) {
        const m = ITEM.exec(l)
        if (m) items.push({ text: m[3], nested: m[1].length > 1 })
        else items[items.length - 1].text += ` ${l.trim()}`
      }
      out.push({ t: 'list', start: /\d/.test(first[2]) ? parseInt(first[2], 10) : null, items })
      continue
    }
    const para = [line]
    i++
    para.push(...takeWhile(l => Boolean(l.trim()) && !FENCE.test(l) && !HEADING.test(l) && !ROW.test(l) && !ITEM.test(l)))
    out.push({ t: 'para', text: para.map(l => l.replace(/^>\s?/, '')).join('\n') })
  }
  return out
}
