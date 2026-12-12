import { Hono } from 'hono'
import { PhoneAccessOff, type PhoneAccess } from './phone-access.js'
import type { PhoneDevices } from './phone-devices.js'

// /api/phone on the main app (local mode only). The management routes are for the Mac's own console:
// the phone gateway's allowlist keeps them off the phone listener. GET /me is the phone's own.
export function phoneRoutes(access: PhoneAccess, devices: PhoneDevices): Hono {
  const app = new Hono()

  const readOn = async (c: { req: { json: () => Promise<unknown> } }): Promise<boolean | null> => {
    try {
      const body = await c.req.json() as { on?: unknown }
      return typeof body?.on === 'boolean' ? body.on : null
    } catch {
      return null
    }
  }

  app.get('/status', async (c) => c.json(await access.status()))

  app.put('/enabled', async (c) => {
    const on = await readOn(c)
    if (on === null) return c.json({ error: 'Body must be { "on": true | false }' }, 400)
    return c.json(await access.setEnabled(on))
  })

  app.put('/keep-awake', async (c) => {
    const on = await readOn(c)
    if (on === null) return c.json({ error: 'Body must be { "on": true | false }' }, 400)
    return c.json(await access.setKeepAwake(on))
  })

  app.post('/serve', async (c) => c.json(await access.setupServe()))

  app.post('/pair-code', async (c) => {
    c.header('Cache-Control', 'no-store')
    try {
      return c.json(await access.pairCode())
    } catch (err) {
      if (err instanceof PhoneAccessOff) return c.json({ error: err.message }, 409)
      throw err
    }
  })

  app.put('/devices/:id', async (c) => {
    let name = ''
    try { name = String((await c.req.json() as { name?: unknown }).name ?? '').trim() } catch {}
    if (!name) return c.json({ error: 'A name is required' }, 400)
    if (!devices.rename(c.req.param('id'), name)) return c.json({ error: 'No such device' }, 404)
    return c.json({ ok: true, devices: devices.list() })
  })

  app.delete('/devices/:id', (c) => {
    if (!devices.revoke(c.req.param('id'))) return c.json({ error: 'No such device' }, 404)
    return c.json({ ok: true, devices: devices.list() })
  })

  // the gateway sets x-forge-device (and strips any the phone sent); the Mac's console gets device null
  app.get('/me', async (c) => {
    const id = c.req.header('x-forge-device')
    const device = id ? devices.list().find((d) => d.id === id) ?? null : null
    return c.json({ device, keepAwake: await access.keepAwakeStatus() })
  })

  return app
}
