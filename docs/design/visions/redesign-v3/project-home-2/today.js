// What a session of today's Orky carries beside its conversation. Every name and number is invented.
window.ORKY_TODAY = {
  marks: {"github": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path fill=\"currentColor\" d=\"M12 .3a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2c-3.3.7-4-1.6-4-1.6-.6-1.4-1.4-1.8-1.4-1.8-1-.7.1-.7.1-.7 1.2.1 1.9 1.2 1.9 1.2 1 1.8 2.8 1.3 3.5 1 0-.8.4-1.3.7-1.6-2.7-.3-5.5-1.3-5.5-6 0-1.2.5-2.3 1.3-3.1-.2-.4-.6-1.6.1-3.2 0 0 1-.3 3.3 1.2a11.5 11.5 0 0 1 6 0C17.3 4.7 18.3 5 18.3 5c.7 1.6.2 2.8.1 3.2.8.8 1.3 1.9 1.3 3.1 0 4.7-2.8 5.7-5.5 6 .4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6A12 12 0 0 0 12 .3\"/></svg>", "linear": "<svg viewBox=\"0 0 100 100\" aria-hidden=\"true\"><path fill=\"currentColor\" d=\"M1.2 61.5c-.2-.9.9-1.5 1.6-.9l36.5 36.5c.7.7.1 1.8-.9 1.6C20 94.5 5.5 80 1.2 61.5ZM0 46.9c0 .3.1.6.3.8l52 52c.2.2.5.3.8.3 2.4-.1 4.7-.5 7-.9.8-.2 1-1.1.5-1.6L2.6 39.4c-.6-.5-1.5-.3-1.7.5-.4 2.3-.8 4.6-.9 7ZM4.2 29.7c-.2.4-.1.8.2 1.1l64.8 64.8c.3.3.7.4 1.1.2 1.8-.8 3.5-1.7 5.2-2.7.6-.3.6-1.1.2-1.5L8.4 24.3c-.5-.5-1.2-.4-1.5.2-1 1.7-1.9 3.4-2.7 5.2ZM12.7 18.1c-.4-.4-.4-1 0-1.4C21.8 6.5 35.1 0 50 0c27.6 0 50 22.4 50 50 0 14.8-6.5 28.2-16.7 37.3-.4.3-1 .3-1.4 0L12.7 18.1Z\"/></svg>", "notion": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><rect x=\"2.5\" y=\"2.5\" width=\"19\" height=\"19\" rx=\"3.5\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\"/><path d=\"M8 17V7.2h1.2l5.6 7.6V7h1.4\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linejoin=\"round\"/></svg>"},
  // what each session watches: its ticket or page every 3 minutes, its pull requests every 2
  sources: {
    s1: [{ src: 'linear', where: 'ATL-311', title: 'Date picker loses focus in Safari', status: 'In progress', total: 3 }],
    s2: [{ src: 'notion', where: 'Interviews with three inspectors', total: 1 }],
    s3: [{ src: 'linear', where: 'LUM-88', title: 'Ask for notifications after the first save', status: 'In review', total: 2 }, { src: 'github', where: '#209', title: 'Ask for notifications after the first save', verdict: 'Approved', total: 4 }],
    s4: [{ src: 'linear', where: 'ATL-298', title: 'Checkout: address step', status: 'In progress', total: 5, broken: 'Linear signed this account out' }, { src: 'github', where: '#455', title: 'Checkout: address step', verdict: 'Draft', total: 0 }],
    s5: [{ src: 'github', where: '#482', title: 'Rate limiter per API key', verdict: 'Waiting for review', total: 2 }],
  },
  updates: {
    s1: [
      { id: 'u1', src: 'linear', where: 'ATL-311', who: 'Maya Ortiz', kind: 'comment', at: '2 h', text: 'Two people on support saw it on iPad too.', seen: true },
    ],
    s3: [
      { id: 'u2', src: 'github', where: '#209', who: 'Priya Nair', kind: 'comment', at: '6 min', text: 'If the save fails we should not ask. Can this wait for the promise?', code: { file: 'src/notes/save.ts', at: 41, lines: [[40, '  store.save(note)'], [41, '  askForNotifications()'], [42, '}']] } },
      { id: 'u3', src: 'linear', where: 'LUM-88', who: 'Tom Becker', kind: 'edit', at: '14 min', text: 'changed the description', diff: [[' ', 'Ask once, after the first note is saved.'], ['-', 'Show it again after a week.'], ['+', 'Never show it again after a no.']] },
      { id: 'u4', src: 'github', where: '#209', who: 'Tom Becker', kind: 'comment', at: '1 h', text: 'Approved. Nice and small.', seen: true },
    ],
    s5: [
      { id: 'u5', src: 'github', where: '#482', who: 'Ines Duarte', kind: 'comment', at: '20 min', text: 'The window now slides, see the last commit.', seen: true },
    ],
  },
  // these arrive while you watch, so you can see how the page takes them
  incoming: [
    { after: 14000, sid: 's1', item: { id: 'u6', src: 'linear', where: 'ATL-311', who: 'Maya Ortiz', kind: 'comment', at: 'now', text: 'It also closes with Shift and Tab. Please cover that one.' } },
    { after: 48000, sid: 's2', item: { id: 'u7', src: 'notion', where: 'Interviews with three inspectors', who: 'Leo Marsh', kind: 'edit', at: 'now', text: 'changed the page', diff: [[' ', 'Handover happens at midday.'], ['+', 'Sometimes two inspectors stay on the same site until the evening.']] } },
  ],
  subagents: {
    s1: [{ id: 'a1', type: 'Explore', task: 'Find every use of the focus trap', room: 'done', took: '41 s', uses: 9 }],
    s2: [{ id: 'a2', type: 'Explore', task: 'Read the interviews and list the constraints', room: 'done', took: '52 s', uses: 6 }],
    s3: [{ id: 'a3', type: 'general-purpose', task: 'Write the tests for the first save', room: 'done', took: '3 min', uses: 21 }, { id: 'a4', type: 'code-review', task: 'Read the diff before it goes out', room: 'done', took: '1 min', uses: 8 }],
    s4: [
      { id: 'a5', type: 'Explore', task: 'Find every caller of AddressForm', room: 'work', took: '1 min', uses: 7, tools: ['Grep AddressForm', 'Read Checkout.tsx', 'Glob **/address*', 'Read AddressForm.test.tsx'] },
      { id: 'a6', type: 'general-purpose', task: 'Port the postcode table', room: 'work', took: '2 min', uses: 14, tools: ['Edit postcode.ts', 'Bash pnpm vitest postcode', 'Read postcodes.csv'] },
      { id: 'a7', type: 'code-review', task: 'Check the form against the accessibility list', room: 'work', took: '38 s', uses: 4, tools: ['Read AddressForm.tsx', 'Grep aria-describedby'] },
      { id: 'a8', type: 'Plan', task: 'Read the checkout spec', room: 'done', took: '1 min', uses: 12 },
    ],
  },
  mcps: [
    { id: 'linear', name: 'Linear', from: 'claude.ai', tools: 38 },
    { id: 'notion', name: 'Notion', from: 'claude.ai', tools: 22 },
    { id: 'figma', name: 'Figma', from: 'claude.ai', out: true, tools: 11 },
    { id: 'playwright', name: 'playwright', from: 'This project', tools: 21 },
    { id: 'postgres', name: 'postgres', from: 'This project', tools: 6 },
    { id: 'context7', name: 'context7', from: 'Plugin', tools: 2 },
    { id: 'sentry', name: 'sentry', from: 'The account', tools: 14, off: true },
  ],
  plugins: [
    { name: 'superpowers', run: ['/superpowers:brainstorming', '/superpowers:writing-plans', '/superpowers:systematic-debugging'] },
    { name: 'kioku', run: ['/kioku:kioku', '/kioku:kioku-evolve'] },
    { name: 'context7', run: ['/context7:docs'] },
    { name: 'studio-skills', run: ['/studio-skills:code-review', '/studio-skills:write-doc'] },
    { name: 'frontend-design', off: true, run: [] },
  ],
  memory: {
    chain: { studio: [['Personal', 7], ['Studio', 42]], personal: [['Personal', 7]] },
    pages: { 'atlas-web': 18, 'pulse-api': 11, 'field-notes': 3, 'lumen-mobile': 9, 'tally-billing': 14 },
    wrote: { 'atlas-web': ['Safari does not focus a button on click', '2 d'], 'field-notes': ['Phones only in the first version', '3 d'], 'lumen-mobile': ['Ask for permissions after a success, never on launch', '1 d'], 'tally-billing': ['Totals are kept in cents', '5 d'], 'pulse-api': ['Limits are counted per key, not per address', '4 d'] },
  },
  stack: { 'atlas-web': 'Next.js, Vitest, Playwright', 'pulse-api': 'Hono, Vitest', 'lumen-mobile': 'Expo, Jest', 'tally-billing': 'Rails, RSpec' },
}
