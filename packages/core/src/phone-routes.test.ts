import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Hono } from 'hono'
import type { Runner } from './task-review.js'
import { PhoneAccess } from './phone-access.js'
import { PhoneDevices } from './phone-devices.js'
import { KeepAwake } from './keep-awake.js'
import { StateTracker } from './session-state.js'
import { phoneRoutes } from './phone-routes.js'

const IP = '100.101.102.103'
const run: Runner = async (_bin, args) => {
  const line = args.join(' ')
  if (line === 'ip -4') return { code: 0, stdout: `${IP}\n`, stderr: '' }
  if (line === 'status --json') return { code: 0, stdout: JSON.stringify({ Self: { DNSName: 'studio-mac.example-tailnet.ts.net.' } }), stderr: '' }
  if (line === 'serve status --json') return { code: 0, stdout: '{}', stderr: '' }
  return { code: 1, stdout: '', stderr: 'unexpected' }
}

describe('phoneRoutes', () => {
  let dir: string
  let states: StateTracker
  let keepAwake: KeepAwake
  let devices: PhoneDevices
  let access: PhoneAccess
  let app: Hono
  let listening: number

  const send = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
    app.request(`http://localhost:3000/api/phone${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    })

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'forge-phone-routes-'))
    states = new StateTracker()
    keepAwake = new KeepAwake({ states, spawn: (() => ({ kill: () => true })) as never, onBattery: async () => false })
    devices = new PhoneDevices({ file: join(dir, 'devices.json') })
    listening = 0
    access = new PhoneAccess({
      // no Tailscale socket from this machine's home folder
      dataDir: dir, run, tailscale: { bin: 'tailscale', socket: null }, keepAwake, devices, mainPort: () => 3000,
      listen: async () => { listening++; return { close: () => { listening-- } } },
    })
    app = new Hono()
    app.route('/api/phone', phoneRoutes(access, devices))
  })

  afterEach(() => {
    access.dispose()
    keepAwake.dispose()
    states.dispose()
    rmSync(dir, { recursive: true, force: true })
  })

  it('PUT /enabled round-trips', async () => {
    const on = await send('PUT', '/enabled', { on: true })
    expect(on.status).toBe(200)
    expect(await on.json()).toMatchObject({ enabled: true, listening: { host: IP, port: 3001 } })
    expect(listening).toBe(1)
    const status = await (await send('GET', '/status')).json()
    expect(status).toMatchObject({ enabled: true, phoneUrl: `http://${IP}:3001` })
    const off = await send('PUT', '/enabled', { on: false })
    expect(await off.json()).toMatchObject({ enabled: false, listening: null })
    expect(listening).toBe(0)
  })

  it('refuses a body without a boolean', async () => {
    expect((await send('PUT', '/enabled', { on: 'yes' })).status).toBe(400)
    expect((await send('PUT', '/keep-awake', {})).status).toBe(400)
  })

  it('PUT /keep-awake switches it', async () => {
    const res = await send('PUT', '/keep-awake', { on: true })
    expect((await res.json()).keepAwake.enabled).toBe(true)
  })

  it('PUT /keep-awake sets the mode and the hours, and refuses others', async () => {
    const res = await send('PUT', '/keep-awake', { mode: 'always' })
    expect((await res.json()).keepAwake).toMatchObject({ mode: 'always', waitingHours: 2 })
    const hours = await send('PUT', '/keep-awake', { mode: 'sessions', waitingHours: null })
    expect((await hours.json()).keepAwake).toMatchObject({ mode: 'sessions', waitingHours: null })
    expect((await send('PUT', '/keep-awake', { mode: 'nap' })).status).toBe(400)
    expect((await send('PUT', '/keep-awake', { waitingHours: 3 })).status).toBe(400)
    const battery = await send('PUT', '/keep-awake', { batteryWhileWorking: true })
    expect((await battery.json()).keepAwake.batteryWhileWorking).toBe(true)
    expect((await send('PUT', '/keep-awake', { batteryWhileWorking: 'yes' })).status).toBe(400)
  })

  it('POST /pair-code answers 409 while off and a code while on', async () => {
    expect((await send('POST', '/pair-code')).status).toBe(409)
    await send('PUT', '/enabled', { on: true })
    const res = await send('POST', '/pair-code')
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.code).toMatch(/^\d{6}$/)
    expect(body.url).toBe(`http://${IP}:3001/pair?code=${body.code}`)
    expect(body.qrSvg).toContain('<svg')
  })

  it('DELETE /devices/:id revokes', async () => {
    const { code } = devices.newCode()
    const paired = devices.redeem(code, 'iPhone')
    if (!('token' in paired)) throw new Error('pairing failed')
    const res = await send('DELETE', `/devices/${paired.device.id}`)
    expect(res.status).toBe(200)
    expect(devices.verify(paired.token)).toBeNull()
    expect((await send('DELETE', `/devices/${paired.device.id}`)).status).toBe(404)
  })

  it('PUT /devices/:id renames', async () => {
    const { code } = devices.newCode()
    const paired = devices.redeem(code, 'iPhone')
    if (!('token' in paired)) throw new Error('pairing failed')
    const res = await send('PUT', `/devices/${paired.device.id}`, { name: 'Work phone' })
    expect(res.status).toBe(200)
    expect(devices.list()[0].name).toBe('Work phone')
    expect((await send('PUT', `/devices/${paired.device.id}`, { name: '' })).status).toBe(400)
    expect((await send('PUT', '/devices/nope', { name: 'x' })).status).toBe(404)
  })

  it('GET /me answers the calling device and the keep-awake state', async () => {
    const { code } = devices.newCode()
    const paired = devices.redeem(code, 'iPhone')
    if (!('token' in paired)) throw new Error('pairing failed')
    const me = await (await send('GET', '/me', undefined, { 'x-forge-device': paired.device.id })).json()
    expect(me.device).toMatchObject({ id: paired.device.id, name: 'iPhone' })
    expect(me.keepAwake).toMatchObject({ enabled: false, onPower: true })
    const nobody = await (await send('GET', '/me')).json()
    expect(nobody.device).toBeNull()
  })

  it('subscribes the calling device to push and unsubscribes it', async () => {
    const push = new Hono()
    push.route('/api/phone', phoneRoutes(access, devices, { publicKey: () => 'BKEY' }))
    const call = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
      push.request(`http://localhost:3000/api/phone${path}`, { method, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) })
    const { code } = devices.newCode()
    const paired = devices.redeem(code, 'Android phone')
    if (!('token' in paired)) throw new Error('pairing failed')
    const me = { 'x-forge-device': paired.device.id }
    const subscription = { endpoint: 'https://push.example.test/1', keys: { p256dh: 'p', auth: 'a' } }
    expect(await (await call('GET', '/push/key')).json()).toEqual({ key: 'BKEY' })
    expect((await call('POST', '/push/subscribe', subscription)).status).toBe(400)
    expect((await call('POST', '/push/subscribe', { endpoint: 'http://insecure.test' }, me)).status).toBe(400)
    expect((await call('POST', '/push/subscribe', subscription, me)).status).toBe(200)
    expect(devices.subscriptions()).toEqual([{ deviceId: paired.device.id, subscription }])
    expect((await call('POST', '/push/unsubscribe', {}, me)).status).toBe(200)
    expect(devices.subscriptions()).toEqual([])
  })
})
