import { Hono } from 'hono'
import type { Context } from 'hono'
import { checkConfig, parseScope, StartError, type StartInstructions } from './start-instructions.js'

const STATUS = { bad_request: 400, not_found: 404, conflict: 409, upstream: 502 } as const

function fail(c: Context, e: unknown) {
  if (e instanceof StartError) return c.json({ error: e.message }, STATUS[e.code])
  return c.json({ error: e instanceof Error ? e.message : String(e) }, 500)
}

async function body(c: Context): Promise<Record<string, unknown> | null> {
  try {
    const b = await c.req.json() as unknown
    return b && typeof b === 'object' && !Array.isArray(b) ? b as Record<string, unknown> : null
  } catch {
    return null
  }
}

// /api/cw/start-instructions/:kind/:name — kind is account or project
export function startInstructionsRoutes(store: StartInstructions) {
  const app = new Hono()

  app.get('/:kind/:name', (c) => {
    const scope = parseScope(c.req.param('kind'), c.req.param('name'))
    if (!scope) return c.json({ error: 'Invalid scope' }, 400)
    return c.json(store.view(scope))
  })

  app.put('/:kind/:name', async (c) => {
    const scope = parseScope(c.req.param('kind'), c.req.param('name'))
    if (!scope) return c.json({ error: 'Invalid scope' }, 400)
    const b = await body(c)
    const config = checkConfig(b)
    if (!config) return c.json({ error: 'Text up to 64 KB and up to 16 distinct Notion page links' }, 400)
    try {
      return c.json(store.save(scope, config, b?.importLegacy === true))
    } catch (e) {
      return fail(c, e)
    }
  })

  // reads the page again and answers it with the snapshot it would replace; keep saves it
  app.post('/:kind/:name/refresh', async (c) => {
    const scope = parseScope(c.req.param('kind'), c.req.param('name'))
    const b = await body(c)
    if (!scope || typeof b?.url !== 'string') return c.json({ error: 'Invalid request' }, 400)
    try {
      return c.json(await store.refresh(scope, b.url))
    } catch (e) {
      return fail(c, e)
    }
  })

  app.post('/:kind/:name/keep', async (c) => {
    const scope = parseScope(c.req.param('kind'), c.req.param('name'))
    const b = await body(c)
    if (!scope || typeof b?.url !== 'string') return c.json({ error: 'Invalid request' }, 400)
    try {
      if (b.discard === true) {
        store.discard(scope, b.url)
        return c.json(store.view(scope))
      }
      return c.json(store.keep(scope, b.url))
    } catch (e) {
      return fail(c, e)
    }
  })

  return app
}
