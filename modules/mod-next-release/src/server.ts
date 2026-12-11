import { defineModule, defineAction, defineRoute, type ForgeContext } from '@forge-dev/sdk'
import { readNow, settingsOf, stateOf } from './reader'

const STALE_MS = 30 * 60_000

// readNow joins a reading in progress, and lastAttemptAt keeps a failing reader from being asked at every open
async function readIfStale(ctx: ForgeContext) {
  if (!settingsOf(ctx).project) return
  const last = await ctx.storage.get<string>('lastAttemptAt')
  if (last && Date.now() - new Date(last).getTime() < STALE_MS) return
  readNow(ctx).catch(() => {})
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
  ],
})
