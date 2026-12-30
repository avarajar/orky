// Invented sample data shared by the three proposals, so only the layout differs.
{
const projects = [
  { id: 'atlas-web', hue: 1, account: 'studio', repo: 'example/atlas-web', base: 'main', goal: 'Storefront and checkout' },
  { id: 'pulse-api', hue: 2, account: 'studio', repo: 'example/pulse-api', base: 'develop', goal: 'Public API and rate limits' },
  { id: 'field-notes', hue: 4, account: 'personal', repo: null, goal: 'An offline notebook for site inspectors' },
  { id: 'lumen-mobile', hue: 3, account: 'studio', repo: 'example/lumen-mobile', base: 'main', goal: 'iOS and Android app' },
  { id: 'tally-billing', hue: 5, account: 'studio', repo: 'example/tally-billing', base: 'main', goal: 'Invoices and reconciliation' },
  { id: 'brand-refresh', hue: 2, account: 'personal', repo: null, goal: 'New name, type and colour for the studio' },
  { id: 'nimbus-infra', hue: 6, account: 'studio', repo: 'example/nimbus-infra', base: 'main', goal: 'Terraform and deploys' },
  { id: 'quill-docs', hue: 1, account: 'personal', repo: 'example/quill-docs', base: 'main', goal: 'Documentation site' },
  { id: 'kelp-admin', hue: 3, account: 'studio', repo: 'example/kelp-admin', base: 'main', goal: 'Back office' },
]
// state: permission | question | error | unread (finished, not read yet) | working | idle | done
// type: task (shown as Dev) | review | loop | general (a conversation, no worktree)
const live = [
  { id: 's1', project: 'atlas-web', type: 'task', title: 'Date picker loses focus in Safari', ticket: 'ATL-311', harness: 'Claude Code', model: 'opus', state: 'permission', since: '4 min',
    says: 'Wants to run pnpm test date-picker --browser webkit', branch: 'task/atl-311', add: 31, del: 5, files: 2, pr: null, context: 42, tokens: '1.2M', cost: '$2.74' },
  { id: 's2', project: 'field-notes', type: 'general', title: 'Compare offline storage options', harness: 'Claude Code', model: 'opus', state: 'question', since: '11 min',
    says: 'Should two inspectors be able to edit the same note offline?', context: 28, tokens: '410k', cost: '$0.96' },
  { id: 's3', project: 'lumen-mobile', type: 'task', title: 'Ask for notifications after the first save', ticket: 'LUM-88', harness: 'Claude Code', model: 'sonnet', state: 'unread', since: '26 min',
    says: 'Done. PR #209 is open and its checks pass', branch: 'task/lum-88', add: 148, del: 22, files: 6, pr: { n: 209, status: 'Ready to merge' }, updates: 2, context: 61, tokens: '2.0M', cost: '$1.88' },
  { id: 's4', project: 'atlas-web', type: 'task', title: 'Checkout: address step', ticket: 'ATL-298', harness: 'Claude Code', model: 'opus', state: 'working', since: '7 min',
    says: 'Writing the postcode lookup, 3 subagents running', branch: 'task/atl-298', add: 402, del: 67, files: 14, pr: { n: 455, status: 'Draft' }, context: 73, tokens: '5.1M', cost: '$9.12',
    subagents: [{ name: 'Explore', task: 'Find every caller of AddressForm', state: 'working', tool: 'Grep AddressForm' }, { name: 'General', task: 'Port the postcode table', state: 'working', tool: 'Edit postcode.ts' }, { name: 'Explore', task: 'Read the checkout spec', state: 'done', tool: '12 tools' }] },
  { id: 's5', project: 'pulse-api', type: 'review', title: 'Rate limiter per API key', ticket: 'PR #482', harness: 'Codex', model: 'gpt', state: 'working', since: '2 min',
    says: 'Reading limiter.ts and its tests', branch: 'feat/key-limits', add: 212, del: 40, files: 8, pr: { n: 482, status: 'Needs review' }, context: 19, tokens: '300k', cost: '' },
  { id: 's6', project: 'tally-billing', type: 'loop', title: 'Keep invoice totals in step', harness: 'Claude Code', model: 'sonnet', state: 'working', since: '1 h',
    says: 'Round 4 of 10, 2 mismatches left', branch: 'loop/totals', add: 58, del: 31, files: 3, pr: null, context: 35, tokens: '3.3M', cost: '$4.05' },
]
const quiet = {
  'atlas-web': ['Cart badge counts twice', 'Search results keep the filter', 'Empty wishlist message', 'Image zoom on touch', 'Coupon field error text', 'Slow product page on 3G', 'Sticky header covers anchors', 'Gift card balance', 'Returns form copy', 'Currency switcher', 'Sitemap for new categories', 'Skeletons on the grid'],
  'pulse-api': ['Webhook retries', 'Cursor pagination', 'Audit log export', 'Key rotation', 'Idempotency header', 'Openapi drift check', 'Timeouts on bulk import', 'Sandbox keys'],
  'field-notes': ['Interview notes, three inspectors', 'First screens on paper', 'Names for the product'],
  'lumen-mobile': ['Dark mode on the map', 'Crash on cold start', 'Haptics on save', 'Tablet layout', 'Offline banner', 'Font scaling', 'Share sheet'],
  'tally-billing': ['Credit notes', 'Tax rounding', 'PDF footer', 'Dunning emails', 'Ledger export'],
  'brand-refresh': ['Type pairings', 'Logo directions, round two'],
  'nimbus-infra': ['Preview environments', 'Rotate the staging certs', 'Cheaper log storage', 'Backups restore drill'],
  'quill-docs': ['Search index', 'Versioned pages', 'Broken links', 'Quickstart rewrite'],
  'kelp-admin': ['Bulk edit users', 'Role matrix', 'CSV import errors'],
}
const ages = ['2 h', '5 h', 'yesterday', '2 d', '3 d', '5 d', '8 d', '12 d', '3 wk', '5 wk', '2 mo', '3 mo']
const outcomes = ['PR merged', 'Changes not committed', 'Waiting on QA', 'PR open, needs review', 'Stopped halfway', 'Answered']
const old = Object.entries(quiet).flatMap(([project, titles], p) => titles.map((title, i) => {
  const git = projects.find(x => x.id === project).repo !== null
  return { id: `${project}-${i}`, project, title, type: git ? (i % 5 === 3 ? 'review' : 'task') : 'general', harness: i % 6 === 4 ? 'Codex' : 'Claude Code', model: 'opus',
    state: i > 7 ? 'done' : 'idle', since: ages[Math.min(i + (p % 3), 11)], says: git ? outcomes[(i + p) % 5] : 'Answered', disk: git ? `${(0.3 + ((i * 7 + p) % 9) / 5).toFixed(1)} GB` : null }
}))

// role: you | agent | tools (folded) | ask (permission) | question
const talk = {
  s1: [
    { role: 'you', at: '10:42', text: 'The date picker closes when I press Tab in Safari. Chrome is fine. Ticket ATL-311.' },
    { role: 'tools', text: 'Read 6 files, searched for focus handlers', took: '38 s' },
    { role: 'agent', at: '10:44', text: 'Safari does not focus a button on click, so relatedTarget is empty and the blur handler treats every move as leaving the popover. I will keep focus inside with the trap we already use in the dialog, and restore it to the input on close.' },
    { role: 'tools', text: 'Edited DatePicker.tsx and useFocusTrap.ts, +31 -5', took: '1 min' },
    { role: 'agent', at: '10:47', text: 'Both files are changed. I want to run the date picker tests in WebKit before I commit.' },
    { role: 'ask', tool: 'Bash', command: 'pnpm test date-picker --browser webkit', why: 'Run the date picker tests in WebKit', options: ['Allow', 'Allow for this session', 'Deny'] },
  ],
  s2: [
    { role: 'you', at: '9:58', text: 'Inspectors spend half the day without signal. Read the interview page and the two captures and tell me how we should store notes.' },
    { role: 'tools', text: 'Read 1 Notion page, 2 captures and the brief', took: '52 s' },
    { role: 'agent', at: '10:01', text: 'Everything points to notes living on the device first and syncing when signal returns. SQLite on the device covers search and photos. What changes the design is conflicts: all three inspectors work alone, but one hands sites over at midday.' },
    { role: 'question', text: 'Should two inspectors be able to edit the same note offline?', options: [{ label: 'No, one owner per site', detail: 'Simplest. A handover moves the whole site.' }, { label: 'Yes, merge both', detail: 'Needs conflict handling in every field.' }, { label: 'Yes, keep both versions', detail: 'The inspector picks one later.' }] },
  ],
}
// Codex has no readable transcript, so this session is a real terminal
const terminal = `codex · gpt · ~/pulse-api

> Review PR 482, the rate limiter per API key

• Read  src/limiter.ts, src/limiter.test.ts
• Ran   git diff origin/develop...HEAD --stat
  8 files changed, 212 insertions(+), 40 deletions(-)

• The window resets on a fixed minute, so a client can send
  two full quotas across the boundary. Checking whether the
  tests cover it.

• Running  pnpm vitest run limiter
`
const diff = [
  { file: 'src/components/DatePicker.tsx', add: 9, del: 2, lines: [[' ', 'const close = () => {'], ['-', '  input.blur()'], ['+', '  restoreFocus()'], ['+', '  requestAnimationFrame(() => input.focus())'], [' ', '}']] },
  { file: 'src/hooks/useFocusTrap.ts', add: 22, del: 3, lines: [[' ', 'export function useFocusTrap(root) {'], ['-', '  if (!e.relatedTarget) return leave()'], ['+', '  // Safari leaves relatedTarget empty on click'], ['+', '  const next = e.relatedTarget ?? document.activeElement'], ['+', '  if (!root.contains(next)) return leave()']] },
]
// field-notes: a project with no repository. read = what the agent can use of each item
const material = [
  { id: 'm1', kind: 'notion', title: 'Interviews with three inspectors', from: 'notion.so', added: '6 d', read: 'Read 2 h ago', note: 'Pages 1 to 3 cover signal and handovers' },
  { id: 'm2', kind: 'capture', title: 'Paper form, front', from: 'Pasted', added: '6 d', read: 'Image' },
  { id: 'm3', kind: 'capture', title: 'Competing app, list screen', from: 'Dropped', added: '4 d', read: 'Image' },
  { id: 'm4', kind: 'figma', title: 'First screens', from: 'figma.com', added: '3 d', read: 'Changed since it was read' },
  { id: 'm5', kind: 'note', title: 'Things I must not forget', from: 'You', added: '3 d', read: 'Text', note: 'Gloves. Rain. Photos before words. Never lose a note.' },
  { id: 'm6', kind: 'file', title: 'inspection-rules-2026.pdf', from: 'Dropped', added: '2 d', read: '48 pages read' },
  { id: 'm7', kind: 'link', title: 'Forum thread on glove-friendly screens', from: 'forum.example.com', added: '1 d', read: 'Needs sign-in, not read' },
]
const brief = { title: 'Field notes', goal: 'An offline notebook for site inspectors',
  body: ['Inspectors write on paper because the app they have stops without signal. They type everything again at night.', 'The first version covers one job: record a visit with photos and notes, with no signal, and never lose anything.'],
  out: 'Not now: reports, teams, a web version.' }
const decisions = [
  { text: 'Phones only, no tablet in the first version', at: '3 d', from: 'First screens on paper' },
  { text: 'Photos come before text on every screen', at: '3 d', from: 'First screens on paper' },
  { text: 'Notes live on the device and sync later', at: '2 h', from: 'Compare offline storage options' },
]
const limits = [{ account: 'studio', harness: 'Claude Code', window: '5 h', pct: 63 }, { account: 'studio', harness: 'Claude Code', window: '7 d', pct: 41 }, { account: 'personal', harness: 'Claude Code', window: '7 d', pct: 14 }, { account: 'studio', harness: 'Codex', window: '7 d', pct: 22 }]
// every page Orky already has; none may disappear
const pages = ['Accounts', 'Agents', 'Skills', 'Prototypes', 'QA', 'Memory', 'Infra', 'Phone']
const modules = ['Today', 'Rady', 'Next release']
window.ORKY = { projects, sessions: [...live, ...old], talk, terminal, diff, material, brief, decisions, limits, pages, modules }
}
