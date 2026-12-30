// The invented working day the demo server shows. Every date hangs on `now`.

export const HOME = '/Users/demo'
const CODE = `${HOME}/code`
const ORG = 'https://github.com/tidewater-studio'
const LINEAR = 'https://linear.app/tidewater/issue'

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR
const slug = text => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const oid = seed => [...Array(40)].map((_, i) => ((seed * 7919 + i * i * 31 + i * seed) % 16).toString(16)).join('')

export const PROJECT_IMAGE = '7c1d9e4ab05f42d38e6ba1907f3c52d8.png'
export const CHECKOUT_NOTION = 'https://www.notion.so/tidewater/Checkout-principles-2f4c8a1be07d4c0d9a3e51b6c7d80912'
const TIMELINE_NOTION = 'https://www.notion.so/tidewater/Incident-timeline-9b1f3c6de2a84f7ab05d17c4e8f62a3b'

export function buildWorld(now = Date.now()) {
  const iso = ago => new Date(now - ago).toISOString()

  const projects = {
    acorn: { path: `${CODE}/acorn`, account: 'studio', type: 'web', registered: iso(212 * DAY) },
    lighthouse: { path: `${CODE}/lighthouse`, account: 'studio', type: 'web', registered: iso(148 * DAY) },
    tidepool: { path: `${CODE}/tidepool`, account: 'personal', type: 'mobile', registered: iso(96 * DAY) },
    mapmaker: { path: `${CODE}/mapmaker`, account: 'personal', type: 'library', harness: 'opencode', registered: iso(41 * DAY) },
  }

  const accounts = ['personal', 'studio']

  // ["user" | "agent", minutes ago, text] or ["tool", minutes ago, tool, target]
  const talk = (key, rows) => rows.map(([role, ago, a, b], i) => {
    const base = { id: `${slug(key)}-${String(i).padStart(4, '0')}:0`, role }
    const at = now - ago * MIN
    return role === 'tool' ? { ...base, tool: a, ...(b ? { target: b } : {}), at } : { ...base, text: a, at }
  })

  const pr = (project, number, title, author, base, more = {}) => ({
    status: 'found', number, title, author, url: `${ORG}/${project}/pull/${number}`, state: 'OPEN', isDraft: false,
    baseRefName: base, headRefOid: oid(number), checks: 'passing', review: 'REVIEW_REQUIRED', merge: 'blocked', ...more,
  })

  const comment = (source, where, id, author, ago, body, more = {}) => ({
    id: `${source}:${id}`, source, where, author, body, at: iso(ago * MIN), url: null, state: 'history', ...more,
  })
  const linear = (ticket, title, status, text) => ({
    key: `linear:${ticket}`, source: 'linear', where: ticket, url: `${LINEAR}/${ticket}/${slug(title)}`, ref: ticket, title,
    state: 'ok', detail: null, checkedAt: iso(MIN), failures: 0, baselined: true, snapshot: { text, title, status },
  })
  const github = (project, p) => ({
    key: `github:tidewater-studio/${project}#${p.number}`, source: 'github', where: `PR #${p.number}`, url: p.url, ref: `tidewater-studio/${project}#${p.number}`,
    title: p.title, verdict: p.review ? p.review.toLowerCase() : null,
    state: 'ok', detail: null, checkedAt: iso(MIN), failures: 0, baselined: true, snapshot: { text: p.title },
  })

  const sessions = new Map()
  const add = (project, dir, s) => {
    const { cw = {}, files = [], state, ...rest } = s
    const type = cw.type ?? 'task'
    const session = {
      cw: {
        project, type, account: projects[project]?.account ?? 'personal', harness: 'claude', workflow: '',
        worktree: type === 'loop' ? '' : type === 'general' ? projects[project]?.path ?? '' : `${projects[project].path}/.tasks/${dir.replace(/^(task|review)-/, '')}`,
        notes: type === 'review' ? 'REVIEW_NOTES.md' : 'TASK_NOTES.md', status: 'active', opens: 3, sessionDir: dir, ...cw,
      },
      state: state ? { confidence: 1, source: 'hooks', ...state } : null,
      items: [], ask: [], review: null, updates: { sources: [], items: [] }, subagents: { main: null, agents: [] },
      metrics: { context: 12, tokens: 24_000, cost: 0.42 }, files, disabledMcps: [], notes: '', ...rest,
    }
    sessions.set(`${project}::${dir}`, session)
    return session
  }

  // what git and GitHub say about a session, with its totals added up from its files
  const review = (project, branch, base, files, { uncommitted = 0, commits = 1, unpushed = 0, prs = [], workspace = 'ready' } = {}) => {
    const main = prs.find(p => p.state === 'OPEN') ?? prs[0]
    const warnings = []
    if (uncommitted) warnings.push('uncommitted')
    if (unpushed) warnings.push('unpushed')
    if (main?.state === 'OPEN') warnings.push('pr-open')
    return {
      workspace, branch, base: `origin/${base}`, uncommitted, commits, upstream: unpushed === commits && !prs.length ? null : `origin/${branch}`, unpushed,
      diff: { files: files.length, insertions: files.reduce((n, f) => n + f[1], 0), deletions: files.reduce((n, f) => n + f[2], 0) },
      pr: main ?? { status: 'none' }, prs,
      github: main ? { url: `${main.url}/files`, label: 'View PR on GitHub' }
        : unpushed === commits ? { url: null, reason: 'Push the branch first' }
        : { url: `${ORG}/${project}/compare/${base}...${encodeURIComponent(branch)}`, label: 'View on GitHub' },
      closeWarnings: warnings,
    }
  }

  /* ── acorn: a small shop for seeds and garden tools ── */

  {
    const key = 'task-ACN-214', title = 'Retry failed payments without charging twice'
    const files = [
      ['services/billing/src/charge.ts', 64, 21], ['services/billing/src/retry.ts', 88, 0], ['services/billing/src/ledger.ts', 19, 6],
      ['services/billing/test/retry.test.ts', 121, 0], ['db/migrations/0042_charge_attempts.sql', 14, 0],
    ]
    add('acorn', key, {
      files,
      cw: { task: 'ACN-214', source: 'linear', source_url: `${LINEAR}/ACN-214/${slug(title)}`, model: 'opus', base_branch: 'main', created: iso(3 * HOUR), last_opened: iso(48 * MIN) },
      state: { state: 'permission', since: now - 4 * MIN, permission: { tool: 'Bash', target: 'pnpm db:migrate' } },
      metrics: { context: 41, tokens: 82_400, cost: 3.86 },
      review: review('acorn', 'task/ACN-214', 'main', files, { uncommitted: 5, commits: 2, unpushed: 2 }),
      updates: {
        sources: [linear('ACN-214', title, 'In Progress', 'When the bank times out we retry the charge. Some people were charged twice.\n\nDone when:\n- a retry never creates a second charge\n- a failed retry shows in the ledger')],
        items: [comment('linear', 'ACN-214', 'acn214-1', 'Mara', 26 * 60, 'Two people wrote in about this yesterday. Order 10482 is the clearest one to test with.', { url: `${LINEAR}/ACN-214#comment-1` })],
      },
      ask: [{
        kind: 'permission', title: 'Bash command',
        command: ['pnpm db:migrate --filter billing \\', '  --database-url "$TEST_DATABASE_URL" \\', '  --to 0042_charge_attempts'],
        note: 'Create the charge_attempts table in the test database',
        question: 'Do you want to proceed?',
        options: ['Yes', 'Yes, and don\'t ask again for pnpm db:migrate commands in this project', 'No, and tell Claude what to do differently (esc)'],
      }],
      after: 'The migration ran and all 34 billing tests pass.\n\nA retry now reuses the first attempt\'s key, so the bank answers with the original charge. Order 10482 replays to **one** charge.\n\nShall I open the pull request?',
      items: talk(key, [
        ['user', 47, 'Work on ACN-214. Read the ticket first and tell me what causes the double charge before you change anything.'],
        ['tool', 46.5, 'mcp__claude_ai_Linear__get_issue', 'ACN-214'],
        ['tool', 46, 'Grep', '"createCharge"'],
        ['tool', 45.5, 'Read', 'charge.ts'],
        ['tool', 45, 'Read', 'ledger.ts'],
        ['agent', 43, 'The double charge comes from the retry, not from the bank.\n\n`createCharge` makes a new idempotency key on **every** call. When the first request times out, the bank may still finish it, and our retry looks like a new charge:\n\n```ts\nasync function createCharge(order: Order) {\n  const key = randomUUID() // new on each retry\n  return bank.charge({ amount: order.total, key })\n}\n```\n\nI suggest we save the key with the order before the first call, and reuse it on each retry. That needs one small table, `charge_attempts`.'],
        ['user', 38, 'Good. Keep the retry count low and write down every attempt.'],
        ['tool', 37, 'Write', '0042_charge_attempts.sql'],
        ['tool', 35, 'Write', 'retry.ts'],
        ['tool', 31, 'Edit', 'charge.ts'],
        ['tool', 28, 'Edit', 'ledger.ts'],
        ['tool', 22, 'Write', 'retry.test.ts'],
        ['agent', 9, 'The retry is in place. It tries three times and saves each attempt:\n\n| Attempt | Waits | Key |\n| --- | --- | --- |\n| 1 | 0 s | new, saved first |\n| 2 | 2 s | same as attempt 1 |\n| 3 | 10 s | same as attempt 1 |\n\nThe tests need the new table, so I will run the migration on the **test** database only.'],
        ['tool', 4, 'Bash', 'pnpm db:migrate'],
      ]),
    })
  }

  {
    const key = 'task-ACN-198', title = 'Show delivery dates at checkout'
    const files = [
      ['apps/web/src/checkout/DeliveryDate.tsx', 142, 0], ['apps/web/src/checkout/Summary.tsx', 38, 17], ['services/shipping/src/estimate.ts', 97, 12],
      ['services/shipping/src/holidays.ts', 54, 0], ['services/shipping/test/estimate.test.ts', 133, 4], ['packages/i18n/en.json', 11, 1],
    ]
    const p = pr('acorn', 412, title, 'you', 'main', { checks: 'pending', review: 'CHANGES_REQUESTED', merge: 'blocked' })
    const at = m => now - m * MIN
    add('acorn', key, {
      files,
      cw: { task: 'ACN-198', source: 'linear', source_url: `${LINEAR}/ACN-198/${slug(title)}`, model: 'opus', base_branch: 'main', created: iso(2 * DAY), last_opened: iso(25 * MIN), opens: 7 },
      state: { state: 'working', since: now - 12 * MIN },
      metrics: { context: 58, tokens: 116_300, cost: 9.41 },
      review: review('acorn', 'task/ACN-198', 'main', files, { uncommitted: 2, commits: 6, unpushed: 1, prs: [p] }),
      updates: {
        sources: [linear('ACN-198', title, 'In Review', 'Show the day an order arrives before people pay.\n- use the warehouse calendar\n- show a range when we are not sure'), github('acorn', p)],
        items: [
          comment('github', 'PR #412', 'review-comment:88120', 'mara', 14, 'This counts Saturday as a working day. The warehouse is closed on weekends, so a Friday order would show a date we cannot meet.', {
            state: 'new', kind: 'comment', url: `${p.url}#discussion_r88120`, context: 'services/shipping/src/estimate.ts',
            excerpt: { path: 'services/shipping/src/estimate.ts', line: 48, lines: [{ n: 46, text: 'const cutoff = setHours(order.placedAt, 14)' }, { n: 47, text: 'const start = order.placedAt > cutoff ? addDays(cutoff, 1) : cutoff' }, { n: 48, text: 'return addDays(start, carrier.days)' }] },
          }),
          { ...comment('linear', 'ACN-198', 'edit', 'Description', 22, '- - show one date\n+ - show a range when we are not sure\n+ - say "Arrives by" and not "Estimated delivery"', { state: 'new', kind: 'edit', url: `${LINEAR}/ACN-198` }), id: 'linear:ACN-198:edit:k3f9' },
          comment('github', 'PR #412', 'review:5521', 'mara', 15, 'Requested changes', { state: 'seen', url: `${p.url}#pullrequestreview-5521` }),
          comment('linear', 'ACN-198', 'acn198-2', 'Teo', 28 * 60, 'The carrier sends its holidays once a year. I put the file in the shared folder.', { url: `${LINEAR}/ACN-198#comment-2` }),
        ],
      },
      subagents: {
        main: { tool: { name: 'Agent', target: 'Check the date in every time zone' } },
        agents: [
          { id: 'a71c04', type: 'Explore', description: 'Find every place that shows a delivery date', state: 'done', tool: null, toolUses: 18, startedAt: at(11), endedAt: at(8) },
          { id: 'b20f9d', type: 'general-purpose', description: 'Write tests for weekends and holidays', state: 'working', tool: { name: 'Edit', target: 'estimate.test.ts' }, toolUses: 14, startedAt: at(7), endedAt: null },
          { id: 'c3e817', type: 'general-purpose', description: 'Check the date in every time zone', state: 'working', tool: { name: 'Bash', target: 'pnpm test' }, toolUses: 9, startedAt: at(6), endedAt: null },
        ],
      },
      transcripts: {
        a71c04: {
          prompt: 'Find every place in apps/web and services that shows or computes a delivery date. List the file, the function and whether it uses the warehouse calendar.',
          steps: [['Grep', '"deliveryDate"'], ['Grep', '"addDays"'], ['Read', 'Summary.tsx'], ['Read', 'estimate.ts'], ['Read', 'order-email.tsx'], ['Glob', '"**/*shipping*"']].map(([tool, target], i) => ({ tool, target, at: at(10.8 - i * 0.4) })),
          answer: 'Three places show a delivery date:\n\n1. `Summary.tsx`, the checkout summary. It adds days without the calendar.\n2. `order-email.tsx`, the confirmation email. It copies the date from the order, so it is right once the order is.\n3. `estimate.ts`, the only place that computes it.\n\nChanging `estimate.ts` fixes all three.',
        },
        b20f9d: {
          prompt: 'Write tests for services/shipping/src/estimate.ts. Cover a Friday order after 14:00, a public holiday on a Monday and the last week of the year.',
          steps: [['Read', 'estimate.ts'], ['Read', 'holidays.ts'], ['Edit', 'estimate.test.ts'], ['Bash', 'pnpm test'], ['Edit', 'estimate.test.ts']].map(([tool, target], i) => ({ tool, target, at: at(6.8 - i) })), answer: null,
        },
        c3e817: {
          prompt: 'Run the estimate tests with TZ set to UTC, America/Bogota, Europe/Madrid and Pacific/Auckland. Report any date that changes.',
          steps: [['Read', 'estimate.ts'], ['Bash', 'pnpm test'], ['Bash', 'pnpm test']].map(([tool, target], i) => ({ tool, target, at: at(5.6 - i) })), answer: null,
        },
      },
      after: 'Weekends and holidays are now skipped, and the date is the same in all four time zones I tried. I pushed the fix and answered Mara on the pull request.',
      items: talk(key, [
        ['user', 24, 'Mara left comments on the pull request. Go through them and fix what makes sense.'],
        ['tool', 23.5, 'Bash', 'gh pr'],
        ['tool', 23, 'Read', 'estimate.ts'],
        ['agent', 21, 'Mara is right: `addDays` counts Saturday and Sunday, so a Friday order shows Sunday.\n\nI will:\n- skip weekends and the carrier\'s holidays\n- show a range when the carrier gives one\n- keep the 14:00 cutoff in the warehouse\'s own time zone'],
        ['user', 13, 'Yes, go ahead. Check time zones too, we had a bug there last spring.'],
        ['tool', 12, 'Write', 'holidays.ts'],
        ['tool', 11, 'Agent', 'Find every place that shows a delivery date'],
        ['tool', 9, 'Edit', 'estimate.ts'],
        ['agent', 7.5, 'Only `estimate.ts` computes the date, so one fix covers the summary and the email. Two helpers are now on the tests and the time zones.'],
        ['tool', 7, 'Agent', 'Write tests for weekends and holidays'],
        ['tool', 6, 'Agent', 'Check the date in every time zone'],
        ['tool', 2, 'Edit', 'Summary.tsx'],
      ]),
    })
  }

  {
    const key = 'review-pr-431', title = 'Group cart lines by seller'
    const files = [['apps/web/src/cart/Cart.tsx', 76, 41], ['apps/web/src/cart/group.ts', 48, 0], ['apps/web/src/cart/group.test.ts', 62, 0], ['services/cart/src/totals.ts', 23, 18]]
    const p = pr('acorn', 431, title, 'teo', 'main', { review: 'CHANGES_REQUESTED', viewer: { author: false, approval: null } })
    add('acorn', key, {
      files,
      cw: { type: 'review', pr: '431', model: 'sonnet', created: iso(5 * HOUR), last_opened: iso(70 * MIN), opens: 2 },
      state: { state: 'waiting', since: now - 18 * MIN },
      metrics: { context: 33, tokens: 66_100, cost: 1.72 },
      review: review('acorn', 'teo/group-by-seller', 'main', files, { commits: 4, prs: [p] }),
      updates: {
        sources: [github('acorn', p)],
        items: [
          comment('github', 'PR #431', 'issue:7713', 'teo', 34, 'I moved the grouping to its own file and added the test you asked for. The rounding is still open, I would like to hear what you prefer.', { state: 'new', url: `${p.url}#issuecomment-7713` }),
          comment('github', 'PR #431', 'review-comment:7702', 'you', 190, 'Each seller\'s subtotal is rounded on its own, so three of them can add up to one cent more than the total.', { state: 'seen', url: `${p.url}#discussion_r7702`, context: 'services/cart/src/totals.ts' }),
        ],
      },
      auto: {
        on: true, state: 'missing', detail: '1 of your 3 comments still needs a look', at: iso(16 * MIN), head: p.headRefOid,
        verdicts: [
          { id: 'c1', text: 'Move the grouping out of the component', url: `${p.url}#discussion_r7700`, verdict: 'done', why: 'group.ts holds it now and Cart.tsx only calls it.' },
          { id: 'c2', text: 'Add a test with a cart from one seller', url: `${p.url}#discussion_r7701`, verdict: 'done', why: 'group.test.ts covers one, two and five sellers.' },
          { id: 'c3', text: 'Subtotals can add up to one cent more', url: `${p.url}#discussion_r7702`, verdict: 'not_done', why: 'totals.ts still rounds each subtotal before adding them.' },
        ],
      },
      items: talk(key, [
        ['user', 69, 'Review this pull request. Look closely at the totals.'],
        ['tool', 68, 'Bash', 'gh pr'],
        ['tool', 66, 'Read', 'totals.ts'],
        ['tool', 64, 'Read', 'group.ts'],
        ['tool', 60, 'Bash', 'pnpm test'],
        ['user', 24, 'Teo pushed new commits. Is it ready?'],
        ['tool', 23, 'Bash', 'git diff'],
        ['tool', 21, 'Read', 'totals.ts'],
        ['agent', 18, 'Not yet, but it is close. Two of your three comments are done and one is left.\n\n**Still open:** `totals.ts` rounds each seller\'s subtotal before adding them. With three sellers at 3.335 the cart shows 10.02 and the order charges 10.01.\n\n```ts\n// round once, at the end\nconst total = round(lines.reduce((sum, line) => sum + line.price * line.quantity, 0))\n```\n\nThe rest is good: the grouping is easy to read, and the tests cover one, two and five sellers.'],
      ]),
    })
  }

  add('acorn', 'loop-watch-the-release-checks', {
    cw: { type: 'loop', task: 'watch-the-release-checks', loop_prompt: 'Check the release branch. If a check fails, say which one and why.', loop_interval: '15m', model: 'haiku', created: iso(DAY), last_opened: iso(26 * HOUR), opens: 1 },
    state: { state: 'idle', since: now - 9 * MIN },
    metrics: { context: 22, tokens: 44_000, cost: 0.61 },
    items: talk('loop-watch', [
      ['user', 26 * 60, '/loop 15m Check the release branch. If a check fails, say which one and why.'],
      ['tool', 39, 'Bash', 'gh run'],
      ['agent', 38, 'All 6 checks pass on `release/2.8`.'],
      ['tool', 24, 'Bash', 'gh run'],
      ['agent', 23, 'All 6 checks pass on `release/2.8`.'],
      ['tool', 10, 'Bash', 'gh run'],
      ['agent', 9, 'All 6 checks pass on `release/2.8`. The next look is in 15 minutes.'],
    ]),
  })

  {
    const title = 'Let people save a cart for later'
    const files = [['apps/web/src/cart/Saved.tsx', 118, 3], ['services/cart/src/saved.ts', 74, 0]]
    const p = pr('acorn', 398, title, 'you', 'main', { state: 'MERGED', review: 'APPROVED', merge: null })
    add('acorn', 'task-ACN-187', {
      files,
      cw: { task: 'ACN-187', status: 'done', source: 'linear', source_url: `${LINEAR}/ACN-187/${slug(title)}`, model: 'opus', created: iso(6 * DAY), last_opened: iso(2 * DAY), closed: iso(2 * DAY), opens: 9 },
      review: review('acorn', 'task/ACN-187', 'main', files, { workspace: 'missing', commits: 5, prs: [p] }),
      updates: { sources: [linear('ACN-187', title, 'Done', 'Save a cart and come back to it on another device.'), github('acorn', p)], items: [comment('github', 'PR #398', 'review:5102', 'mara', 2 * 24 * 60 + 90, 'Lovely, thank you. Merging.', { state: 'seen', url: p.url })] },
      items: talk('acn187', [['user', 2 * 24 * 60 + 120, 'Open the pull request.'], ['tool', 2 * 24 * 60 + 118, 'Bash', 'gh pr'], ['agent', 2 * 24 * 60 + 117, 'Pull request #398 is open and its checks pass.']]),
    })
  }

  /* ── lighthouse: tells people when their site is down ── */

  {
    const key = 'task-Incident-timeline', title = 'Incident timeline'
    const files = [['apps/status/src/timeline/Timeline.tsx', 96, 0], ['apps/status/src/timeline/events.ts', 41, 0]]
    add('lighthouse', key, {
      files,
      cw: { task: 'Incident-timeline', source: 'notion', source_url: TIMELINE_NOTION, model: 'opus', base_branch: 'main', created: iso(4 * HOUR), last_opened: iso(35 * MIN), opens: 2 },
      state: { state: 'permission', since: now - 7 * MIN, permission: { tool: 'AskUserQuestion' } },
      metrics: { context: 27, tokens: 54_900, cost: 2.14 },
      review: review('lighthouse', 'task/Incident-timeline', 'main', files, { uncommitted: 2, commits: 1, unpushed: 1 }),
      updates: {
        sources: [{
          key: 'notion:9b1f3c6de2a84f7ab05d17c4e8f62a3b', source: 'notion', where: 'Notion page', url: TIMELINE_NOTION, ref: '9b1f3c6de2a84f7ab05d17c4e8f62a3b', title,
          state: 'ok', detail: null, checkedAt: iso(2 * MIN), failures: 0, baselined: true, snapshot: { text: 'Show what happened during an incident, minute by minute.' },
        }],
        items: [comment('notion', 'Notion page', 'n1', 'Mara', 20 * 60, 'People asked for this after the outage in November. They want to know when we knew.', { url: TIMELINE_NOTION, context: 'minute by minute' })],
      },
      ask: [
        {
          kind: 'menu', title: 'Ask · Order', question: 'Which event should the timeline show first?',
          options: [
            { label: 'Newest first', detail: 'People land on what is happening now. It matches the status page.' },
            { label: 'Oldest first', detail: 'It reads like a story, from the first alert to the fix.' },
            { label: 'Newest first while open, then oldest first', detail: 'It turns around when the incident is closed.' },
            { label: 'Type something else', typed: true },
          ],
        },
        {
          kind: 'menu', title: 'Ask · Updates', question: 'Should people get an email for each new event?',
          options: [
            { label: 'Only when it starts and ends', detail: 'Two emails for each incident.' },
            { label: 'For every event', detail: 'The November outage would have sent 14.' },
            { label: 'Type something else', typed: true },
          ],
        },
      ],
      after: 'The timeline follows your two answers. Open `localhost:4300/incidents/118` to see the November outage in it.\n\nThe empty state and the phone layout are next.',
      items: talk(key, [
        ['user', 34, 'Read the Notion page and build the first version of the incident timeline. Ask me when something is not decided there.'],
        ['tool', 33, 'mcp__claude_ai_Notion__notion-fetch', 'Incident timeline'],
        ['tool', 31, 'Glob', '"apps/status/src/**/*.tsx"'],
        ['tool', 28, 'Read', 'StatusPage.tsx'],
        ['tool', 20, 'Write', 'events.ts'],
        ['tool', 14, 'Write', 'Timeline.tsx'],
        ['agent', 8, 'The first version shows each event with its time and who wrote it. Two things are not on the page, so I will ask you.'],
        ['tool', 7, 'AskUserQuestion'],
      ]),
    })
  }

  {
    const key = 'task-LGT-92', title = 'Send alerts to Slack'
    const files = [
      ['services/alerts/src/slack.ts', 156, 0], ['services/alerts/src/channels.ts', 44, 12], ['services/alerts/test/slack.test.ts', 98, 0],
      ['apps/dashboard/src/settings/Slack.tsx', 121, 0], ['docs/alerts.md', 37, 4],
    ]
    const p = pr('lighthouse', 88, title, 'you', 'main', { review: 'APPROVED', merge: 'ready' })
    const staging = pr('lighthouse', 86, `${title} (staging)`, 'you', 'staging', { state: 'MERGED', review: null, merge: null })
    add('lighthouse', key, {
      files,
      cw: { task: 'LGT-92', source: 'linear', source_url: `${LINEAR}/LGT-92/${slug(title)}`, model: 'opus', base_branch: 'main', created: iso(3 * DAY), last_opened: iso(2 * HOUR), opens: 11 },
      state: { state: 'waiting', since: now - 26 * MIN },
      metrics: { context: 64, tokens: 128_900, cost: 12.07 },
      review: review('lighthouse', 'task/LGT-92', 'main', files, { commits: 9, prs: [p, staging] }),
      updates: {
        sources: [linear('LGT-92', title, 'Ready to merge', 'Send an alert to the channel a team picks, and update it when the site is back.'), github('lighthouse', p)],
        items: [
          comment('github', 'PR #88', 'review:6620', 'mara', 41, 'Tried it on staging with three channels. Works well, ship it.', { state: 'seen', url: `${p.url}#pullrequestreview-6620` }),
          comment('linear', 'LGT-92', 'status', 'Status', 41, 'In Review → Ready to merge', { state: 'seen', kind: 'status' }),
        ],
      },
      items: talk(key, [
        ['user', 118, 'Mara asked for one message per incident, not one per check. Change it and run everything.'],
        ['tool', 116, 'Read', 'slack.ts'],
        ['tool', 110, 'Edit', 'slack.ts'],
        ['tool', 98, 'Edit', 'slack.test.ts'],
        ['tool', 91, 'Bash', 'pnpm test'],
        ['agent', 88, 'Now each incident has one message, and later checks update it. The tests pass, and staging has it.'],
        ['user', 31, 'She approved it. Check it one last time and tell me what goes out.'],
        ['tool', 30, 'Bash', 'gh pr'],
        ['tool', 28, 'Bash', 'pnpm build'],
        ['agent', 26, 'Pull request #88 is approved, up to date with `main` and ready to merge.\n\n### What goes out\n\n| Part | Change |\n| --- | --- |\n| Alerts | One Slack message per incident, updated until the site is back |\n| Settings | People pick a channel and send a test message |\n| Docs | How to add the Slack app and which rights it needs |\n\n### What I checked\n\n- 61 tests pass, 14 of them new\n- a site that goes down twice in a minute still sends one message\n- without the Slack app nothing changes: email works as before\n\nThe Slack token has to be in production before you merge. It is called `SLACK_BOT_TOKEN`.'],
      ]),
    })
  }

  {
    const title = 'Check sites from three regions'
    const files = [['services/probe/src/regions.ts', 87, 9], ['services/probe/src/schedule.ts', 31, 26], ['infra/probe.tf', 58, 2]]
    const p = pr('lighthouse', 91, title, 'mara', 'main', { viewer: { author: false, approval: null } })
    add('lighthouse', 'review-pr-91', {
      files,
      cw: { type: 'review', pr: '91', harness: 'codex', model: 'gpt-5-codex', created: iso(50 * MIN), last_opened: iso(50 * MIN), opens: 1 },
      state: { state: 'working', since: now - 3 * MIN, source: 'local', confidence: 0.92 },
      review: review('lighthouse', 'mara/regions', 'main', files, { commits: 3, prs: [p] }),
      updates: { sources: [github('lighthouse', p)], items: [] },
      auto: { on: true, state: 'waiting', detail: 'Waiting for your comments on GitHub', at: iso(40 * MIN), head: null, verdicts: [] },
      after: 'One thing to fix before it goes in: if two of the three regions time out, the site is marked down. The page says all three must agree.',
      items: talk('pr91', [
        ['user', 49, 'Review pull request 91. Is a site marked down too early when one region is slow?'],
        ['tool', 48, 'Bash', 'gh pr'],
        ['tool', 46, 'Read', 'regions.ts'],
        ['agent', 40, 'One slow region is not enough to mark a site down. I am now checking what happens with two.'],
        ['user', 4, 'And look at the cost of the three regions in probe.tf.'],
        ['tool', 3, 'Read', 'probe.tf'],
      ]),
    })
  }

  /* ── tidepool: tides and surf on the phone ── */

  {
    const key = 'task-TDP-57', title = 'Keep forecasts when there is no signal'
    const files = [['app/src/cache/forecasts.ts', 112, 8], ['app/src/screens/Spot.tsx', 27, 11], ['app/src/cache/forecasts.test.ts', 64, 0]]
    add('tidepool', key, {
      files,
      cw: { task: 'TDP-57', source: 'linear', source_url: `${LINEAR}/TDP-57/${slug(title)}`, model: 'sonnet', base_branch: 'main', created: iso(26 * HOUR), last_opened: iso(HOUR), opens: 4 },
      state: { state: 'error', since: now - 11 * MIN },
      metrics: { context: 71, tokens: 142_600, cost: 4.95 },
      review: review('tidepool', 'task/TDP-57', 'main', files, { uncommitted: 3, commits: 2, unpushed: 0 }),
      updates: { sources: [linear('TDP-57', title, 'In Progress', 'Most good spots have no signal. Keep the last seven days on the phone.')], items: [] },
      after: 'I picked up where it stopped. The last seven days now stay on the phone, and the page says how old they are.',
      items: talk(key, [
        ['user', 58, 'Keep the last seven days of each saved spot on the phone, and say how old they are.'],
        ['tool', 56, 'Read', 'forecasts.ts'],
        ['tool', 50, 'Edit', 'forecasts.ts'],
        ['tool', 36, 'Edit', 'Spot.tsx'],
        ['agent', 30, 'Saved spots now open without a signal. I am adding the line that says how old the forecast is.'],
        ['tool', 14, 'Write', 'forecasts.test.ts'],
        ['agent', 11, 'API Error: 529 Overloaded. The request was tried 10 times and did not go through.'],
      ]),
    })
  }

  {
    const key = 'task-TDP-61', title = 'Tide widget for the lock screen'
    const files = [['ios/TideWidget/TideWidget.swift', 188, 0], ['ios/TideWidget/Provider.swift', 73, 0], ['app/src/native/widget.ts', 29, 2], ['ios/Podfile.lock', 14, 9]]
    const p = pr('tidepool', 140, title, 'you', 'main', { review: 'APPROVED', merge: 'conflicts' })
    add('tidepool', key, {
      files,
      cw: { task: 'TDP-61', harness: 'codex', source: 'linear', source_url: `${LINEAR}/TDP-61/${slug(title)}`, model: 'gpt-5-codex', base_branch: 'main', created: iso(5 * DAY), last_opened: iso(20 * HOUR), opens: 6 },
      review: review('tidepool', 'task/TDP-61', 'main', files, { commits: 7, prs: [p] }),
      updates: {
        sources: [linear('TDP-61', title, 'In Review', 'The next high and low tide on the lock screen.'), github('tidepool', p)],
        items: [comment('linear', 'TDP-61', 'tdp61-1', 'Teo', 95, 'I tried it on the old phone and the low tide is cut off with large text. Photo in the ticket.', { state: 'new', url: `${LINEAR}/TDP-61#comment-1` })],
      },
      items: talk(key, [['user', 21 * 60, 'Open the pull request.'], ['tool', 20.9 * 60, 'Bash', 'gh pr'], ['agent', 20.8 * 60, 'Pull request #140 is open.']]),
    })
  }

  add('tidepool', 'loop-update-the-packages', {
    cw: { type: 'loop', task: 'update-the-packages', loop_prompt: 'Update one package, run the tests and commit when they pass.', loop_interval: '1h', model: 'haiku', created: iso(4 * DAY), last_opened: iso(30 * HOUR), opens: 2 },
    items: talk('loop-packages', [['user', 31 * 60, '/loop 1h Update one package, run the tests and commit when they pass.'], ['agent', 30 * 60, 'Updated `expo-location` and committed it. 12 packages are left.']]),
  })

  {
    const title = 'Faster start on old phones'
    const files = [['app/src/App.tsx', 22, 40], ['app/src/boot.ts', 51, 0]]
    const p = pr('tidepool', 133, title, 'you', 'main', { state: 'MERGED', review: 'APPROVED', merge: null })
    add('tidepool', 'task-TDP-49', {
      files,
      cw: { task: 'TDP-49', status: 'done', source: 'linear', source_url: `${LINEAR}/TDP-49/${slug(title)}`, model: 'opus', created: iso(12 * DAY), last_opened: iso(8 * DAY), closed: iso(8 * DAY), opens: 5 },
      review: review('tidepool', 'task/TDP-49', 'main', files, { workspace: 'missing', commits: 3, prs: [p] }),
      updates: { sources: [linear('TDP-49', title, 'Done', 'It takes six seconds on a phone from 2019.'), github('tidepool', p)], items: [] },
      items: talk('tdp49', [['user', 8 * 24 * 60 + 30, 'How long does it take now?'], ['agent', 8 * 24 * 60 + 28, 'It opens in 1.9 seconds on the 2019 phone. It took 6.2 before.']]),
    })
  }

  /* ── mapmaker: a library that draws trail maps ── */

  add('mapmaker', 'task-gpx-import', {
    files: [['src/import/gpx.ts', 134, 0], ['src/import/index.ts', 9, 1], ['test/gpx.test.ts', 71, 0]],
    cw: { task: 'gpx-import', harness: 'opencode', model: 'openrouter/qwen3-coder', base_branch: 'main', created: iso(90 * MIN), last_opened: iso(20 * MIN), opens: 2 },
    state: { state: 'working', since: now - 6 * MIN, source: 'local', confidence: 0.88 },
    review: review('mapmaker', 'task/gpx-import', 'main', [['src/import/gpx.ts', 134, 0], ['src/import/index.ts', 9, 1], ['test/gpx.test.ts', 71, 0]], { uncommitted: 3, commits: 1, unpushed: 1 }),
    after: 'GPX files import with their waypoints. A 40 MB file takes 1.2 seconds.',
    items: talk('gpx', [
      ['user', 19, 'Import GPX files from a watch or a phone. Keep the waypoints and their names.'],
      ['tool', 17, 'Read', 'index.ts'],
      ['tool', 12, 'Write', 'gpx.ts'],
      ['agent', 8, 'Tracks and waypoints import. I am now reading large files in parts so the page does not freeze.'],
      ['tool', 5, 'Edit', 'gpx.ts'],
    ]),
  })

  {
    const key = 'task-MAP-33', title = 'Draw contour lines from height data'
    const files = [['src/contours/trace.ts', 203, 0], ['src/contours/smooth.ts', 66, 0], ['src/layers/index.ts', 17, 5], ['test/contours.test.ts', 92, 0]]
    const p = pr('mapmaker', 57, title, 'you', 'main', { checks: 'failing', review: null, merge: 'blocked' })
    add('mapmaker', key, {
      files,
      cw: { task: 'MAP-33', source: 'linear', source_url: `${LINEAR}/MAP-33/${slug(title)}`, model: 'opus', base_branch: 'main', created: iso(4 * DAY), last_opened: iso(5 * HOUR), opens: 5 },
      review: review('mapmaker', 'task/MAP-33', 'main', files, { commits: 4, prs: [p] }),
      updates: {
        sources: [linear('MAP-33', title, 'In Progress', 'Trace a line every 20 metres and label every fifth one.'), github('mapmaker', p)],
        items: [comment('github', 'PR #57', 'issue:3307', 'teo', 130, 'The lines look great. The test on Windows fails because of the line endings in the sample file.', { state: 'new', url: `${p.url}#issuecomment-3307` })],
      },
      items: talk(key, [
        ['user', 330, 'Smooth the lines a little, they look like stairs.'],
        ['tool', 322, 'Write', 'smooth.ts'],
        ['agent', 305, 'The lines are smooth now and stay within half a metre of the real height. I pushed it to #57.'],
      ]),
    })
  }

  add('mapmaker', 'general-personal-1766912', {
    cw: { type: 'general', firstPrompt: 'How does the tile cache decide what to drop?', model: 'sonnet', created: iso(52 * MIN), last_opened: iso(52 * MIN), opens: 1 },
    state: { state: 'waiting', since: now - 44 * MIN },
    metrics: { context: 9, tokens: 18_200, cost: 0.24 },
    items: talk('general-map', [
      ['user', 51, 'How does the tile cache decide what to drop?'],
      ['tool', 50, 'Grep', '"evict"'],
      ['tool', 49, 'Read', 'tile-cache.ts'],
      ['agent', 44, 'It drops the tile you have not looked at for the longest time, but never one on screen.\n\n1. Each tile gets a number when it is drawn, and the number goes up.\n2. Over 256 tiles, `evict()` removes the lowest numbers.\n3. Tiles on screen are held, so they are skipped.\n\nZooming out quickly can load more than 256 tiles at once. Then the cache grows until you stop moving.\n\nDo you want me to add a hard limit?'],
    ]),
  })

  /* ── no project ── */

  add('__general', 'general-personal-1766840', {
    cw: { type: 'general', task: 'Outline for the harbour talk', model: 'opus', worktree: '', created: iso(27 * HOUR), last_opened: iso(25 * HOUR), opens: 2 },
    items: talk('general-talk', [
      ['user', 26 * 60, 'Help me outline a 20 minute talk about building a tide app for people without a signal.'],
      ['agent', 25 * 60, 'Here is a shape that fits 20 minutes:\n\n1. **The beach** (3 min). A photo, a phone with no signal, a missed tide.\n2. **What we kept on the phone** (7 min). Seven days for each spot.\n3. **What went wrong** (6 min). Old forecasts that looked new.\n4. **What to take home** (4 min). Always say how old the data is.'],
    ]),
  })

  /* ── project pages ── */

  const page = (goal, brief, more = {}) => ({ rev: 3, goal, brief, decisions: [], material: [], ...more })
  const pages = {
    acorn: page('People know what they pay and when it arrives, before they pay.',
      'Acorn sells seeds and garden tools from 40 small growers.\n\nThis month is about the checkout. One in four carts is left on the last page, and the two reasons people give are the delivery date and the price at the end.\n\n- Show the day an order arrives\n- Never charge twice\n- One total, the same on every page', {
        title: 'Acorn shop', leftOut: 'Gift cards and accounts for companies. We come back to them in March.',
        decisions: [
          { id: 'd1', text: 'Say "Arrives by" with a day. Show a range only when the carrier gives one.', at: now - 26 * HOUR, from: 'Show delivery dates at checkout', sessionDir: 'task-ACN-198' },
          { id: 'd2', text: 'Try a failed payment three times at most, with the same key.', at: now - 40 * MIN, from: 'Retry failed payments without charging twice', sessionDir: 'task-ACN-214' },
          { id: 'd3', text: 'The checkout stays on one page.', at: now - 9 * DAY, from: '' },
        ].sort((a, b) => b.at - a.at),
        material: [
          { id: 'm1', kind: 'image', title: 'The new checkout, first sketch', from: 'You', image: PROJECT_IMAGE },
          { id: 'm2', kind: 'notion', title: 'Checkout principles', from: 'notion.so', url: CHECKOUT_NOTION },
          { id: 'm3', kind: 'note', title: 'From the call with Mara', from: 'You', note: 'People open the shop on the phone, standing in the garden. Large buttons, few words.\n\nThe warehouse closes at 14:00 and on weekends.' },
          { id: 'm4', kind: 'figma', title: 'Checkout screens', from: 'figma.com', url: 'https://www.figma.com/design/k3Jx9/Acorn-checkout' },
          { id: 'm5', kind: 'link', title: 'Carrier holidays 2027', from: 'example.com', url: 'https://example.com/carrier/holidays-2027' },
          { id: 'm6', kind: 'file', title: 'left-carts-november.csv', from: 'You' },
        ],
      }),
    lighthouse: page('You hear about it from us, not from your customers.', 'Lighthouse checks a site every minute and tells the right people when it goes down.\n\nAlerts first, then a public page that says what happened.', {
      decisions: [{ id: 'd1', text: 'One message for each incident, updated until it ends.', at: now - 3 * HOUR, from: 'Send alerts to Slack', sessionDir: 'task-LGT-92' }],
      material: [{ id: 'm1', kind: 'notion', title: 'Incident timeline', from: 'notion.so', url: TIMELINE_NOTION }],
    }),
    tidepool: page('The tide for your spot, with or without a signal.', 'An app for iPhone and Android with tides, wind and waves for the spots you save.'),
  }

  /* ── settings ── */

  const cell = (account, harness, more = {}) => ({
    harness, status: 'connected', detail: null, config_env: { claude: 'CLAUDE_CONFIG_DIR', codex: 'CODEX_HOME', pi: 'PI_CODING_AGENT_DIR', opencode: 'OPENCODE_CONFIG_DIR' }[harness],
    config_dir: `${HOME}/.cw/accounts/${account}/${harness}`, provider: 'native', provider_kind: 'native', model: null, unofficial: false, has_api_key: false, ...more,
  })
  const doctor = {
    schema: 1, cw_version: '0.6.2', cw_home: `${HOME}/.cw`, generated: iso(0),
    harnesses: [
      { name: 'claude', installed: true, path: '/opt/homebrew/bin/claude', version: '2.1.278', source: 'builtin' },
      { name: 'codex', installed: true, path: '/opt/homebrew/bin/codex', version: '0.98.0', source: 'builtin' },
      { name: 'pi', installed: false, path: null, version: null, source: 'builtin' },
      { name: 'opencode', installed: true, path: '/opt/homebrew/bin/opencode', version: '1.4.2', source: 'builtin' },
    ],
    accounts: [
      { name: 'personal', root: `${HOME}/.cw/accounts/personal`, layout: 'split', default_harness: 'claude', harnesses: [cell('personal', 'claude', { detail: 'demo@example.com' }), cell('personal', 'codex'), cell('personal', 'pi', { status: 'not_installed' }), cell('personal', 'opencode', { provider: 'openrouter', provider_kind: 'api', model: 'qwen3-coder', has_api_key: true })] },
      { name: 'studio', root: `${HOME}/.cw/accounts/studio`, layout: 'split', default_harness: 'claude', harnesses: [cell('studio', 'claude', { detail: 'demo@tidewater.example' }), cell('studio', 'codex'), cell('studio', 'pi', { status: 'not_installed' }), cell('studio', 'opencode', { status: 'not_logged_in' })] },
    ],
    issues: [], warnings: [],
  }

  const win = (label, percent, resetsIn, scope = null) => ({ label, percent, resetsAt: new Date(now + resetsIn).toISOString(), severity: percent >= 90 ? 'critical' : percent >= 70 ? 'warning' : 'normal', scope })
  const usage = [
    { account: 'personal', harness: 'claude', state: 'ok', windows: [win('5 h', 34, 2.6 * HOUR), win('7 d', 93, 1.4 * DAY)], detail: null, stale: false },
    { account: 'personal', harness: 'codex', state: 'ok', windows: [win('5 h', 12, 4.1 * HOUR), win('7 d', 47, 3.2 * DAY)], detail: null, stale: false },
    { account: 'studio', harness: 'claude', state: 'ok', windows: [win('5 h', 81, 1.2 * HOUR), win('7 d', 58, 2.7 * DAY), win('7 d', 22, 2.7 * DAY, 'Fable')], detail: null, stale: false },
    { account: 'studio', harness: 'codex', state: 'ok', windows: [win('5 h', 26, 3.4 * HOUR), win('7 d', 19, 5.5 * DAY)], detail: null, stale: false },
  ]

  const models = {
    claude: [
      { id: 'opus', label: 'Opus', description: 'Latest Opus · complex reasoning', group: 'Latest' },
      { id: 'sonnet', label: 'Sonnet', description: 'Latest Sonnet · daily coding', group: 'Latest' },
      { id: 'haiku', label: 'Haiku', description: 'Latest Haiku · fast, simple tasks', group: 'Latest' },
      { id: 'fable', label: 'Fable', description: 'Latest Fable', group: 'Latest' },
      { id: 'claude-opus-5-6', label: 'Claude Opus 5.6', group: 'Versions' }, { id: 'claude-sonnet-5-6', label: 'Claude Sonnet 5.6', group: 'Versions' }, { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', group: 'Versions' },
    ],
    codex: [{ id: 'gpt-5-codex', label: 'GPT-5 Codex', description: 'Made for coding', isDefault: true }, { id: 'gpt-5', label: 'GPT-5', description: 'General work' }, { id: 'gpt-5-mini', label: 'GPT-5 mini', description: 'Fast and small' }],
    opencode: [{ id: 'openrouter/qwen3-coder', label: 'qwen3-coder', group: 'openrouter' }, { id: 'openrouter/deepseek-v3.2', label: 'deepseek-v3.2', group: 'openrouter' }],
    pi: [],
  }

  const agents = {
    profiles: [
      { id: 'deep', name: 'Deep work', harness: 'claude', model: 'opus' }, { id: 'quick', name: 'Quick', harness: 'claude', model: 'haiku' },
      { id: 'second-eye', name: 'Second eye', harness: 'codex', model: 'gpt-5-codex' }, { id: 'open', name: 'Open model', harness: 'opencode', model: 'openrouter/qwen3-coder' },
    ],
    defaults: { task: 'deep', review: 'second-eye', loop: 'quick' },
  }

  const mcp = (name, type, source, url) => ({ name, type, source, ...(url ? { url } : {}) })
  const tools = {
    personal: {
      mcps: [mcp('playwright', 'command', 'account'), mcp('github', 'url', 'account', 'https://api.githubcopilot.com/mcp/')],
      plugins: [{ name: 'garden-tools', enabled: true, hasMcp: false, marketplace: 'tidewater' }],
      claudeAi: { state: 'ok', detail: null, connectors: [{ name: 'Linear', status: 'connected', tools: 31 }, { name: 'Notion', status: 'connected', tools: 18 }, { name: 'Gmail', status: 'needs_auth', tools: 0 }] },
    },
    studio: {
      mcps: [mcp('playwright', 'command', 'account'), mcp('postgres', 'command', 'project'), mcp('sentry', 'url', 'account', 'https://mcp.sentry.dev/mcp')],
      plugins: [{ name: 'garden-tools', enabled: true, hasMcp: false, marketplace: 'tidewater' }, { name: 'figma', enabled: true, hasMcp: true, mcpName: 'figma', mcpType: 'url', marketplace: 'claude-plugins-official' }],
      claudeAi: { state: 'ok', detail: null, connectors: [{ name: 'Linear', status: 'connected', tools: 31 }, { name: 'Notion', status: 'connected', tools: 18 }, { name: 'Slack', status: 'connected', tools: 12 }] },
    },
  }

  const branch = (name, ago) => ({ name, at: now - ago })
  const branches = {
    acorn: [branch('main', 2 * HOUR), branch('staging', 5 * HOUR), branch('release/2.8', 20 * HOUR), branch('task/ACN-198', 40 * MIN), branch('teo/group-by-seller', 34 * MIN), branch('release/2.7', 21 * DAY)],
    lighthouse: [branch('main', DAY), branch('staging', 3 * HOUR), branch('task/LGT-92', 2 * HOUR), branch('mara/regions', 55 * MIN)],
    tidepool: [branch('main', 8 * DAY), branch('task/TDP-61', 20 * HOUR), branch('beta', 3 * DAY)],
    mapmaker: [branch('main', 4 * DAY), branch('next', 2 * DAY), branch('task/MAP-33', 5 * HOUR)],
  }

  const instructions = {
    'account:studio': {
      text: 'Read the ticket before you change code.\nKeep pull requests small and write the description in plain words.\nRun the tests before you say it is done.',
      links: [{ url: CHECKOUT_NOTION, title: 'Checkout principles', snapshot: '- One page, one total\n- Say when it arrives\n- Never ask for the same thing twice', readAt: iso(3 * DAY) }],
    },
    'project:tidepool': { text: 'Try every change with the phone in airplane mode.', links: [] },
  }

  return {
    now, projects, accounts, sessions, pages, doctor, usage, models, agents, tools, branches, instructions,
    capabilities: {
      claude: ['skip_permissions', 'agent_teams', 'slash_commands', 'mcp', 'model_flag', 'resume_by_name', 'continue_last'],
      codex: ['headless_login', 'api_key_login', 'custom_provider', 'model_flag', 'continue_last'], pi: ['model_flag'], opencode: ['custom_provider', 'model_flag'],
    },
    contextTokens: { linear: true, notion: true },
    mcpDefaults: ['Linear', 'Notion', 'playwright'],
    baseBranches: { lighthouse: 'staging' },
    repositories: Object.fromEntries(Object.keys(projects).map(name => [name, { url: `${ORG}/${name}` }])),
    editors: [{ id: 'cursor', label: 'Cursor' }, { id: 'vscode', label: 'VS Code' }, { id: 'zed', label: 'Zed' }],
    folders: ['acorn', 'lighthouse', 'tidepool', 'mapmaker', 'harbour-talk', 'field-notes'],
    images: new Map(),
  }
}

export const nextOid = oid
