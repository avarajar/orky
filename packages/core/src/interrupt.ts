// Claude Code's turn as its screen shows it, read before and after an Esc.

const RULE = /^\s*─{10,}/
const SPINNER = /^[·✢✳✶✻✽*] \S.*…/m
const MARK = /Interrupted · What should Claude do instead\?/g

export const isBusyScreen = (screen: string): boolean => SPINNER.test(screen)
export const interruptedMarks = (screen: string): number => screen.match(MARK)?.length ?? 0

// what stands in the prompt between its two rules; its grey hint reads the same as typed text
export function promptText(screen: string): string {
  const lines = screen.split('\n')
  let start = lines.length - 1
  while (start >= 0 && !(lines[start].startsWith('❯') && RULE.test(lines[start - 1] ?? ''))) start--
  if (start < 0) return ''
  const end = lines.findIndex((line, i) => i > start && RULE.test(line))
  return lines.slice(start, end < 0 ? start + 1 : end).map(line => line.slice(2).trimEnd()).join('\n').trim()
}
