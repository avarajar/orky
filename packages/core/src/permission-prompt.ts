// Claude Code's permission dialog as the headless screen shows it: "Do you want to …?" and the numbered
// options under it. The phone's Allow and Deny pick an option here and type its digit, which Claude Code
// takes without Enter, so the screen is read again right before every answer.

export interface PromptOption {
  // the digit that picks it
  key: string
  label: string
}

export interface PermissionPrompt {
  question: string
  options: PromptOption[]
}

export type PermissionAnswer = 'allow' | 'deny' | 'allow-session'

const QUESTION = /^\s*Do you want to .+\?\s*$/
const OPTION = /^\s*[❯›>]?\s*(\d)\.\s+(.+)$/
// blank rows Claude Code may leave between the question and its first option
const GAP_MAX = 2

// the last prompt on screen, null when none is showing
export function parsePermissionPrompt(screen: string): PermissionPrompt | null {
  const lines = screen.split('\n')
  let at = -1
  for (let i = lines.length - 1; i >= 0; i--) {
    if (QUESTION.test(lines[i])) { at = i; break }
  }
  if (at < 0) return null
  const options: PromptOption[] = []
  let gap = 0
  for (let i = at + 1; i < lines.length; i++) {
    const line = lines[i]
    const option = OPTION.exec(line)
    if (option) {
      options.push({ key: option[1], label: option[2].trim() })
      continue
    }
    if (!line.trim()) {
      // the options end at the first blank row after them
      if (options.length || ++gap > GAP_MAX) break
      continue
    }
    // Claude Code wraps a long option onto indented rows under it; a word it broke reads with a space
    if (options.length && /^\s/.test(line)) {
      options[options.length - 1].label += ` ${line.trim()}`
      continue
    }
    break
  }
  if (options.length < 2) return null
  return { question: lines[at].trim(), options }
}

// allow is the plain Yes, allow-session the "Yes, and …" one, deny the No
export function optionFor(answer: PermissionAnswer, options: PromptOption[]): PromptOption | null {
  const pick = (test: (label: string) => boolean) => options.find(o => test(o.label)) ?? null
  switch (answer) {
    case 'allow': return pick(l => l === 'Yes')
    case 'allow-session': return pick(l => l.startsWith('Yes, and'))
    case 'deny': return pick(l => l === 'No' || l.startsWith('No,') || l.startsWith('No '))
  }
}
