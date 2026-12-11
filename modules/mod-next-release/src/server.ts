import { defineModule, defineAction, defineRoute, ModuleError, type ForgeContext } from '@forge-dev/sdk'
import { readNow, settingsOf, stateOf, type Issue, type Reading } from './reader'

export interface Started { project: string; sessionDir: string }

const STALE_MS = 30 * 60_000

// readNow joins a reading in progress, and lastAttemptAt keeps a failing reader from being asked at every open
async function readIfStale(ctx: ForgeContext) {
  if (!settingsOf(ctx).project) return
  const last = await ctx.storage.get<string>('lastAttemptAt')
  if (last && Date.now() - new Date(last).getTime() < STALE_MS) return
  readNow(ctx).catch(() => {})
}

const slug = (s: string) => s.normalize('NFKD').replace(/[^\x00-\x7f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)

function briefFor(issue: Issue, version: string): string {
  return [
    `Work on Linear issue ${issue.id}: "${issue.title}", planned for release ${version}.`,
    'Read the issue and its comments with the Linear tools before anything else.',
    issue.branch ? `Linear's branch name for it: ${issue.branch}` : '',
    issue.url ? `Issue: ${issue.url}` : '',
  ].filter(Boolean).join('\n')
}

function findIssue(reading: Reading | undefined, id: string) {
  for (const release of reading?.releases ?? []) {
    const issue = release.issues?.find(i => i.id === id)
    if (issue) return { release, issue }
  }
  throw new ModuleError('not_found', `${id} is not in the last reading`)
}

async function startIssue(ctx: ForgeContext, id: string): Promise<{ session: Started; reused: boolean }> {
  const reading = await ctx.storage.get<Reading>('reading')
  const { release, issue } = findIssue(reading, id)
  const project = reading!.project
  // a session already started for this issue and still listed is opened again
  const before = await ctx.storage.get<Started>(`started/${id}`)
  if (before && before.project === project && (await ctx.sessions.list()).some(s => s.project === before.project && s.sessionDir === before.sessionDir)) {
    return { session: before, reused: true }
  }
  const account = settingsOf(ctx).account || undefined
  const session = await ctx.cw.start({ type: 'work', project, account, task: `${id.toLowerCase()}-${slug(issue.title)}`, description: briefFor(issue, release.version) })
  await ctx.storage.set(`started/${id}`, session)
  return { session, reused: false }
}

export default defineModule({
  routes: [defineRoute({ method: 'GET', path: '/state', handler: (_req, ctx) => stateOf(ctx) })],
  actions: [
    defineAction({
      id: 'refresh',
      label: 'Read now',
      effect: 'local',
      run: async (_input, ctx) => {
        await readNow(ctx)
        return stateOf(ctx)
      },
    }),
    defineAction({
      id: 'read-if-stale',
      label: 'Read if stale',
      effect: 'local',
      run: async (_input, ctx) => {
        await readIfStale(ctx)
        return stateOf(ctx)
      },
    }),
    defineAction<{ id: string }>({
      id: 'start',
      label: 'Start',
      effect: 'local',
      input: { id: { type: 'string', required: true } },
      run: (input, ctx) => startIssue(ctx, input.id),
    }),
  ],
})
