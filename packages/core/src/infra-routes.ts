import { Hono } from 'hono'
import { DockerApiError } from './docker-api.js'
import { Infra, InfraError } from './docker-infra.js'

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,254}$/
const MAX_TARGETS = 2000

function list(value: unknown): string[] | null {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > MAX_TARGETS || !value.every(v => typeof v === 'string' && ID_RE.test(v))) return null
  return value as string[]
}

// The Docker runtime's stacks, unused images, loose volumes and build cache, and the actions on them
export function infraRoutes(infra: Infra): Hono {
  const app = new Hono()

  app.onError((err, c) => {
    if (err instanceof InfraError) return c.json({ error: err.message }, err.status)
    if (err instanceof DockerApiError) return c.json({ error: err.message }, 502)
    throw err
  })

  app.get('/status', async (c) => c.json(await infra.status(c.req.query('fresh') === '1')))

  app.get('/settings', (c) => c.json(infra.settings()))
  app.put('/settings', async (c) => c.json(infra.saveSettings(await c.req.json().catch(() => null))))

  app.post('/stop', async (c) => {
    const body = await c.req.json<{ containers?: unknown }>().catch(() => ({} as { containers?: unknown }))
    const containers = list(body.containers)
    if (!containers?.length) return c.json({ error: 'containers must be a list of container ids' }, 400)
    return c.json({ results: await infra.stop(containers) })
  })

  app.post('/remove', async (c) => {
    const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>))
    if (body.confirm !== true) return c.json({ error: 'removing needs confirm: true' }, 400)
    const containers = list(body.containers)
    const volumes = list(body.volumes)
    const images = list(body.images)
    if (!containers || !volumes || !images) return c.json({ error: 'containers, volumes and images must be lists of ids or names' }, 400)
    if (!containers.length && !volumes.length && !images.length) return c.json({ error: 'nothing to remove' }, 400)
    return c.json(await infra.remove({ containers, volumes, images }))
  })

  app.post('/prune-build-cache', async (c) => {
    const body = await c.req.json<{ confirm?: unknown }>().catch(() => ({} as { confirm?: unknown }))
    if (body.confirm !== true) return c.json({ error: 'pruning needs confirm: true' }, 400)
    return c.json(await infra.pruneBuildCache())
  })

  return app
}
