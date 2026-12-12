import { Hono } from 'hono'
import { PhoneAccessOff, type KeepAwakeChange, type PhoneAccess } from './phone-access.js'
import { isWaitingHours } from './keep-awake.js'
import type { PhoneDevices, PushSubscriptionJSON } from './phone-devices.js'

// /api/phone on the main app (local mode only). The management routes are for the Mac's own console:
// the phone gateway's allowlist keeps them off the phone listener. GET /me is the phone's own.
export function phoneRoutes(access: PhoneAccess, devices: PhoneDevices, push?: { publicKey: () => string }): Hono {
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

  // { on?, mode?: 'sessions' | 'always', waitingHours?: 2 | 4 | 8 | 12 | null, batteryWhileWorking?: boolean }, at least one of them
  app.put('/keep-awake', async (c) => {
    const body = await c.req.json().catch(() => null) as { on?: unknown; mode?: unknown; waitingHours?: unknown; batteryWhileWorking?: unknown } | null
    const change: KeepAwakeChange = {}
    if (body && typeof body.on === 'boolean') change.on = body.on
    if (body && (body.mode === 'sessions' || body.mode === 'always')) change.mode = body.mode
    if (body && 'waitingHours' in body && isWaitingHours(body.waitingHours)) change.waitingHours = body.waitingHours
    if (body && typeof body.batteryWhileWorking === 'boolean') change.batteryWhileWorking = body.batteryWhileWorking
    const given = body ? ['on', 'mode', 'waitingHours', 'batteryWhileWorking'].filter(k => k in body).length : 0
    if (given === 0 || Object.keys(change).length !== given) {
      return c.json({ error: 'Body must be { "on"?: true | false, "mode"?: "sessions" | "always", "waitingHours"?: 2 | 4 | 8 | 12 | null, "batteryWhileWorking"?: true | false }' }, 400)
    }
    return c.json(await access.setKeepAwake(change))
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

  // push: the phone asks for the key, then hands over its browser's subscription, kept on its own device
  if (push) {
    app.get('/push/key', (c) => c.json({ key: push.publicKey() }))

    app.post('/push/subscribe', async (c) => {
      const id = c.req.header('x-forge-device')
      const body = await c.req.json().catch(() => null) as Partial<PushSubscriptionJSON> | null
      const valid = !!body && typeof body.endpoint === 'string' && body.endpoint.startsWith('https://') && body.endpoint.length <= 2048
        && typeof body.keys?.p256dh === 'string' && typeof body.keys?.auth === 'string'
      if (!id) return c.json({ error: 'Only a paired phone can subscribe' }, 400)
      if (!valid) return c.json({ error: 'A push subscription with an https endpoint and keys is required' }, 400)
      const subscription = { endpoint: body.endpoint!, keys: { p256dh: body.keys!.p256dh, auth: body.keys!.auth } }
      if (!devices.setSubscription(id, subscription)) return c.json({ error: 'Unknown device' }, 404)
      return c.json({ ok: true })
    })

    app.post('/push/unsubscribe', (c) => {
      const id = c.req.header('x-forge-device')
      if (!id) return c.json({ error: 'Only a paired phone can unsubscribe' }, 400)
      devices.setSubscription(id, null)
      return c.json({ ok: true })
    })
  }

  return app
}
