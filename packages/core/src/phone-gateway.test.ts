import { readFileSync } from 'node:fs'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PhoneDevices, DEVICE_COOKIE } from './phone-devices.js'
import { createPhoneGateway, phoneAllowed } from './phone-gateway.js'

const PHONE = 'http://100.101.102.103:3001'
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'
const TOKEN = 'master-token-0123456789abcdef'

describe('phoneAllowed', () => {
  it('serves every icon the web app manifest names, so Chrome can install the app', () => {
    const manifest = JSON.parse(readFileSync(new URL('../../console/public/phone.webmanifest', import.meta.url), 'utf8')) as { icons: Array<{ src: string }> }
    expect(manifest.icons.map(i => i.src)).toEqual(expect.arrayContaining(['/orky-192.png', '/orky-512.png']))
    for (const icon of manifest.icons) expect(phoneAllowed('GET', icon.src)).toBe(true)
  })

  it('allows what the phone layout needs', () => {
    expect(phoneAllowed('GET', '/api/cw/permission/app/task-1')).toBe(true)
    expect(phoneAllowed('GET', '/api/cw/spaces')).toBe(true)
    expect(phoneAllowed('GET', '/api/cw/session/proj/task-1')).toBe(true)
    expect(phoneAllowed('GET', '/api/cw/session/proj/task-1/mcps')).toBe(true)
    expect(phoneAllowed('PUT', '/api/cw/session/proj/task-1/mcps')).toBe(true)
    expect(phoneAllowed('POST', '/api/cw/reply/proj/task-1')).toBe(true)
    // a menu's option is picked with a POST; there is nothing to GET there
    expect(phoneAllowed('POST', '/api/cw/choice/proj/task-1')).toBe(true)
    expect(phoneAllowed('GET', '/api/cw/choice/proj/task-1')).toBe(false)
    expect(phoneAllowed('POST', '/api/cw/start')).toBe(true)
    expect(phoneAllowed('GET', '/api/phone/me')).toBe(true)
    expect(phoneAllowed('POST', '/api/phone/push/subscribe')).toBe(true)
    expect(phoneAllowed('GET', '/phone')).toBe(true)
    expect(phoneAllowed('GET', '/phone/s/proj/task-1')).toBe(true)
    expect(phoneAllowed('GET', '/assets/phone-abc123.js')).toBe(true)
    // comments on a session's ticket and pull requests: read, mark seen, paste into its terminal
    expect(phoneAllowed('GET', '/api/cw/updates')).toBe(true)
    expect(phoneAllowed('GET', '/api/cw/updates/proj/task-1')).toBe(true)
    expect(phoneAllowed('POST', '/api/cw/updates/proj/task-1/seen')).toBe(true)
    expect(phoneAllowed('POST', '/api/cw/updates/proj/task-1/send')).toBe(true)
    expect(phoneAllowed('POST', '/api/cw/updates/proj/task-1')).toBe(false)
  })

  it('refuses everything else', () => {
    expect(phoneAllowed('POST', '/api/infra/remove')).toBe(false)
    expect(phoneAllowed('GET', '/api/modules')).toBe(false)
    expect(phoneAllowed('POST', '/api/phone/pair-code')).toBe(false)
    expect(phoneAllowed('GET', '/api/phone/status')).toBe(false)
    expect(phoneAllowed('GET', '/api/kioku/status')).toBe(false)
    expect(phoneAllowed('DELETE', '/api/cw/accounts/me')).toBe(false)
    expect(phoneAllowed('GET', '/api/cw/session/proj/task-1/extra/more')).toBe(false)
    expect(phoneAllowed('POST', '/api/cw/spaces')).toBe(false)
    expect(phoneAllowed('GET', '/index.html')).toBe(false)
    expect(phoneAllowed('GET', '/ws/terminal/proj/task-1')).toBe(false)
  })
})

describe('createPhoneGateway', () => {
  let dir: string
  let devices: PhoneDevices
  let forwarded: Request[]
  let gateway: ReturnType<typeof createPhoneGateway>

  const pair = (): string => {
    const { code } = devices.newCode()
    const result = devices.redeem(code, 'iPhone')
    if (!('token' in result)) throw new Error('pairing failed')
    return result.token
  }

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'forge-phone-gateway-'))
    devices = new PhoneDevices({ file: join(dir, 'devices.json') })
    forwarded = []
    gateway = createPhoneGateway({
      devices,
      authToken: TOKEN,
      mainPort: 3000,
      forward: (req) => { forwarded.push(req); return new Response('forwarded', { status: 200 }) },
    })
  })

  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('answers 401 to an API call without a device', async () => {
    const res = await gateway(new Request(`${PHONE}/api/cw/spaces`))
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'Unauthorized' })
    const wrong = await gateway(new Request(`${PHONE}/api/cw/spaces`, { headers: { cookie: `${DEVICE_COOKIE}=nope` } }))
    expect(wrong.status).toBe(401)
    expect(forwarded).toHaveLength(0)
  })

  it('answers 404 to a route outside the allowlist', async () => {
    const token = pair()
    for (const [method, path] of [['POST', '/api/infra/remove'], ['GET', '/api/modules'], ['POST', '/api/phone/pair-code'], ['GET', '/api/kioku/status']]) {
      const res = await gateway(new Request(`${PHONE}${path}`, { method, headers: { cookie: `${DEVICE_COOKIE}=${token}` } }))
      expect(res.status, `${method} ${path}`).toBe(404)
    }
    const bearer = await gateway(new Request(`${PHONE}/api/modules`, { headers: { authorization: `Bearer ${TOKEN}` } }))
    expect(bearer.status).toBe(404)
    expect(forwarded).toHaveLength(0)
  })

  it("never serves a session's shell, project pages or repository links", async () => {
    const token = pair()
    const page = '/api/cw/project-pages/lantern'
    const calls = [
      ['GET', '/ws/shell/lantern/task-1'], ['GET', '/api/cw/repositories'], ['GET', page], ['PUT', page],
      ['POST', `${page}/images`], ['GET', `${page}/images/${'a'.repeat(32)}.png`], ['DELETE', `${page}/images/${'a'.repeat(32)}.png`],
    ]
    for (const [method, path] of calls) {
      expect(phoneAllowed(method, path), `${method} ${path}`).toBe(false)
      for (const headers of [{ cookie: `${DEVICE_COOKIE}=${token}` }, { authorization: `Bearer ${TOKEN}` }]) {
        expect((await gateway(new Request(`${PHONE}${path}`, { method, headers }))).status, `${method} ${path}`).toBe(404)
      }
    }
    expect(forwarded).toHaveLength(0)
  })

  it('forwards an allowed call as a loopback request without origin or cookies', async () => {
    const token = pair()
    const device = devices.list()[0]
    const res = await gateway(new Request(`${PHONE}/api/cw/reply/proj/task-1?x=1`, {
      method: 'POST',
      headers: {
        cookie: `${DEVICE_COOKIE}=${token}`,
        origin: PHONE,
        'content-type': 'application/json',
        'x-forwarded-for': '100.64.0.9',
        forwarded: 'for=100.64.0.9',
        'x-forge-device': 'someone-else',
      },
      body: JSON.stringify({ text: 'hi' }),
    }))
    expect(res.status).toBe(200)
    expect(forwarded).toHaveLength(1)
    const req = forwarded[0]
    const url = new URL(req.url)
    expect(url.host).toBe('127.0.0.1:3000')
    expect(url.pathname + url.search).toBe('/api/cw/reply/proj/task-1?x=1')
    expect(req.method).toBe('POST')
    for (const name of ['origin', 'cookie', 'authorization', 'forwarded', 'x-forwarded-for']) expect(req.headers.get(name), name).toBeNull()
    expect(req.headers.get('x-forge-device')).toBe(device.id)
    expect(req.headers.get('content-type')).toBe('application/json')
    expect(await req.json()).toEqual({ text: 'hi' })
  })

  it('refuses a start that would skip permissions or create a project', async () => {
    const token = pair()
    const start = (body: unknown) => gateway(new Request(`${PHONE}/api/cw/start`, {
      method: 'POST', headers: { cookie: `${DEVICE_COOKIE}=${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body),
    }))
    const skip = await start({ type: 'general', account: 'x', directory: '/', task: 'go', skipPermissions: true })
    expect(skip.status).toBe(403)
    expect(await skip.json()).toEqual({ error: 'The phone starts sessions with permission prompts on' })
    expect((await start({ type: 'create', project: 'p' })).status).toBe(403)
    expect((await start('not json')).status).toBe(400)
    expect(forwarded).toHaveLength(0)
    expect((await start({ type: 'task', project: 'app', task: 'ABC-1', skipPermissions: false })).status).toBe(200)
    expect(forwarded).toHaveLength(1)
  })

  it('takes the master token as a bearer, with no device id', async () => {
    const res = await gateway(new Request(`${PHONE}/api/cw/spaces`, { headers: { authorization: `Bearer ${TOKEN}`, 'x-forge-device': 'spoofed' } }))
    expect(res.status).toBe(200)
    expect(forwarded[0].headers.get('x-forge-device')).toBe('')
    expect(forwarded[0].headers.get('authorization')).toBeNull()
  })

  it('pairs with a code from the QR and sets a 90-day HttpOnly SameSite=Strict cookie', async () => {
    const { code } = devices.newCode()
    const res = await gateway(new Request(`${PHONE}/pair?code=${code}`, { headers: { 'user-agent': IPHONE_UA, 'x-forwarded-proto': 'https' } }))
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/phone')
    const cookie = res.headers.get('set-cookie') ?? ''
    expect(cookie).toMatch(new RegExp(`^${DEVICE_COOKIE}=[A-Za-z0-9_-]{43}; `))
    expect(cookie).toContain('HttpOnly')
    expect(cookie).toContain('SameSite=Strict')
    expect(cookie).toContain('Max-Age=7776000')
    expect(cookie).toContain('Secure')
    expect(devices.list()[0].name).toBe('iPhone')
    // the cookie it set opens the API
    const token = cookie.split(';')[0].split('=')[1]
    const api = await gateway(new Request(`${PHONE}/api/cw/spaces`, { headers: { cookie: `${DEVICE_COOKIE}=${token}` } }))
    expect(api.status).toBe(200)
  })

  it('sends a wrong QR code back to the pairing screen with the reason', async () => {
    devices.newCode()
    const res = await gateway(new Request(`${PHONE}/pair?code=abc`))
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/phone?pair=invalid')
    expect(res.headers.get('set-cookie')).toBeNull()
  })

  it('pairs from the installed app with six digits', async () => {
    const { code } = devices.newCode()
    const res = await gateway(new Request(`${PHONE}/pair`, {
      method: 'POST', headers: { 'content-type': 'application/json', origin: PHONE, 'user-agent': IPHONE_UA }, body: JSON.stringify({ code }),
    }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    const cookie = res.headers.get('set-cookie') ?? ''
    expect(cookie).toContain(`${DEVICE_COOKIE}=`)
    expect(cookie).not.toContain('Secure')
    const again = await gateway(new Request(`${PHONE}/pair`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }),
    }))
    expect(again.status).toBe(400)
    expect(await again.json()).toEqual({ error: 'invalid' })
  })

  it('refuses an unsafe call from another origin', async () => {
    const token = pair()
    const res = await gateway(new Request(`${PHONE}/api/cw/start`, {
      method: 'POST', headers: { cookie: `${DEVICE_COOKIE}=${token}`, origin: 'https://evil.example' }, body: '{}',
    }))
    expect(res.status).toBe(403)
    const { code } = devices.newCode()
    const pairing = await gateway(new Request(`${PHONE}/pair`, {
      method: 'POST', headers: { origin: 'https://evil.example', 'content-type': 'application/json' }, body: JSON.stringify({ code }),
    }))
    expect(pairing.status).toBe(403)
    expect(forwarded).toHaveLength(0)
  })

  it("accepts the ts.net origin that tailscale serve forwards", async () => {
    const token = pair()
    const res = await gateway(new Request(`${PHONE}/api/cw/start`, {
      method: 'POST',
      headers: {
        cookie: `${DEVICE_COOKIE}=${token}`,
        origin: 'https://studio-mac.example-tailnet.ts.net',
        'x-forwarded-host': 'studio-mac.example-tailnet.ts.net',
        'x-forwarded-proto': 'https',
      },
      body: '{}',
    }))
    expect(res.status).toBe(200)
  })

  it('redirects / to /phone', async () => {
    const res = await gateway(new Request(`${PHONE}/`))
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/phone')
  })

  it('serves the phone shell without a device', async () => {
    const res = await gateway(new Request(`${PHONE}/phone`))
    expect(res.status).toBe(200)
    expect(new URL(forwarded[0].url).pathname).toBe('/phone')
  })

  it('does not serve the desktop console', async () => {
    const token = pair()
    const res = await gateway(new Request(`${PHONE}/index.html`, { headers: { cookie: `${DEVICE_COOKIE}=${token}` } }))
    expect(res.status).toBe(404)
  })
})
