// A Claude Code menu as the headless screen shows it: the folder trust question, a question Claude asks
// (AskUserQuestion) and most other pickers. The selected row carries ❯ and a footer such as
// "enter to confirm · esc to cancel" closes it; without that footer nothing is a menu, so the prompt box
// (which also starts with ❯) never reads as one. The phone answers by moving the selection with the arrow
// keys, reading the screen again, and pressing Enter only once the right row is selected.

export interface ChoiceOption {
  index: number
  label: string
  // the description Claude Code prints under an option
  detail?: string
  // "Type something else": picking it asks for text, which the phone does not type here
  typed?: boolean
}

export interface ChoiceMenu {
  question: string
  options: ChoiceOption[]
  // the row that Enter would pick now
  selected: number
  // checkboxes: Enter does not pick one row, so the phone leaves these to the Mac
  multi: boolean
}

const FOOTER = /(enter to (confirm|select|submit|continue)|esc to cancel)/i
const RULE = /^\s*─{8,}/
const NUMBER = /^(\d+)\.\s+/
const CHECKBOX = /^(\[[ x✔✓]\]|[☐☑☒])\s*/i
const TYPED = /^type something(?: else)?\.?$/i
// how far above its footer a menu may start
const SPAN = 40

export function parseChoiceMenu(screen: string): ChoiceMenu | null {
  const lines = screen.replace(/\s+$/, '').split('\n')
  let footer = -1
  for (let i = lines.length - 1; i >= Math.max(0, lines.length - 6); i--) {
    if (FOOTER.test(lines[i])) { footer = i; break }
  }
  if (footer < 0) return null

  // the block between the last rule above the footer and the footer
  let top = Math.max(0, footer - SPAN)
  for (let i = footer - 1; i >= top; i--) {
    if (RULE.test(lines[i])) { top = i + 1; break }
  }
  const block = lines.slice(top, footer)
  const marked = block.findIndex(l => /^\s*❯\s/.test(l))
  if (marked < 0) return null
  const col = block[marked].indexOf('❯')
  const start = col + 2

  // an option row has ❯ or a blank at the marker's column and its text right where the selected row's begins
  const isOption = (l: string) => {
    const head = l.slice(0, start)
    return (head.trim() === '' || head.trim() === '❯') && l.length > start && l[start] !== ' '
  }
  // a row more deeply indented than the options is the detail of the one above it
  const isDetail = (l: string) => l.trim() !== '' && l.slice(0, start + 1).trim() === ''
  let first = marked
  for (let i = marked - 1; i >= 0; i--) {
    if (isOption(block[i])) first = i
    else if (!isDetail(block[i])) break
  }
  // a row more deeply indented under an option is its detail; a blank row or anything else ends the menu
  const rows: Array<{ text: string; detail: string[]; selected: boolean }> = []
  for (let i = first; i < block.length; i++) {
    const l = block[i]
    if (isOption(l)) { rows.push({ text: l.slice(start).trim(), detail: [], selected: l.slice(0, start).includes('❯') }); continue }
    if (rows.length && isDetail(l)) { rows[rows.length - 1].detail.push(l.trim()); continue }
    break
  }
  if (rows.length < 2) return null

  let multi = false
  const options = rows.map((r, index) => {
    let label = r.text.replace(NUMBER, '')
    if (CHECKBOX.test(label)) { multi = true; label = label.replace(CHECKBOX, '') }
    const option: ChoiceOption = { index, label }
    if (r.detail.length) option.detail = r.detail.join(' ')
    if (TYPED.test(label)) option.typed = true
    return option
  })

  // the question: the last line above the options that asks something, else the nearest text
  const above = block.slice(0, first).map(l => l.trim()).filter(Boolean)
  const asking = [...above].reverse().find(l => l.includes('?'))
  const question = asking ? asking.slice(0, asking.indexOf('?') + 1) : above[above.length - 1] ?? ''

  return { question, options, selected: rows.findIndex(r => r.selected), multi }
}

// the arrow keys that move the selection from one row to another
export function keysToReach(from: number, to: number): string {
  return (to > from ? '\x1b[B' : '\x1b[A').repeat(Math.abs(to - from))
}
