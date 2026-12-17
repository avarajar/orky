import { isAuthorized } from './auth.js'
import { deviceCookie, deviceName, deviceTokenFrom, type PhoneDevices } from './phone-devices.js'

// The phone listener's front door. Every request that reaches it came from another machine (that is
// decided by which listener accepted the socket, never by headers), so it needs a paired device's cookie
// or the master token as a bearer, and it reaches only what the phone layout uses. Allowed requests go on
// to the main app as loopback requests with no Origin, no cookies and no forwarding headers.

const SEG = '[^/]+'
const exact = (paths: string[]) => paths.map((p) => new RegExp(`^${p.replace(/:[a-z]+/g, SEG)}$`))

const API: Record<string, RegExp[]> = {
  GET: exact([
    '/api/health', '/api/cw/spaces', '/api/cw/projects', '/api/cw/accounts', '/api/cw/session/:p/:s', '/api/cw/session-states',
    '/api/cw/review-state/:p/:s', '/api/cw/tools', '/api/cw/mcps', '/api/cw/mcp-defaults', '/api/cw/harnesses', '/api/cw/agents',
    '/api/cw/models', '/api/cw/usage', '/api/cw/session/:p/:s/mcps', '/api/cw/conversation/:p/:s', '/api/cw/screen/:p/:s', '/api/cw/permission/:p/:s',
    '/api/voice/status', '/api/phone/me', '/api/phone/push/key', '/api/cw/updates', '/api/cw/updates/:p/:s',
  ]),
  POST: exact([
    '/api/cw/start', '/api/cw/launch/:p/:s', '/api/cw/reply/:p/:s', '/api/cw/permission/:p/:s', '/api/cw/choice/:p/:s', '/api/cw/remote-control/:p/:s',
    '/api/cw/terminal/kill', '/api/voice/transcribe', '/api/phone/push/subscribe', '/api/phone/push/unsubscribe',
    '/api/cw/updates/:p/:s/seen', '/api/cw/updates/:p/:s/send',
  ]),
  PUT: exact(['/api/cw/session/:p/:s/mcps']),
}

const STATIC = [
  /^\/phone$/, /^\/phone\/.*$/, /^\/phone\.html$/, /^\/assets\/.+$/, /^\/shared\/.+$/, /^\/favicon\.svg$/,
  /^\/phone\.webmanifest$/, /^\/phone-sw\.js$/, /^\/orky-(180|192|512)\.png$/, /^\/pair$/,
]

export function phoneAllowed(method: string, path: string): boolean {
  const verb = method === 'HEAD' ? 'GET' : method
  if (path.startsWith('/api/')) return (API[verb] ?? []).some((re) => re.test(path))
  if (path === '/pair') return verb === 'GET' || verb === 'POST'
  return verb === 'GET' && STATIC.some((re) => re.test(path))
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])
// what never crosses to the main app: who sent it and how it was routed is the gateway's business
const DROPPED_HEADERS = new Set(['origin', 'host', 'cookie', 'authorization', 'forwarded', 'x-forge-device', 'connection', 'keep-alive', 'upgrade', 'content-length', 'transfer-encoding', 'referer'])

const json = (body: unknown, status: number, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } })

const redirect = (location: string, headers: Record<string, string> = {}) =>
  new Response(null, { status: 302, headers: { location, 'cache-control': 'no-store', ...headers } })

// tailscale serve terminates HTTPS and says so; the request's own URL covers direct HTTP
function isSecure(req: Request, url: URL): boolean {
  return req.headers.get('x-forwarded-proto') === 'https' || url.protocol === 'https:'
}

// CSRF: an unsafe call must come from no page at all, or from the address the phone opened
function sameOrigin(req: Request, url: URL): boolean {
  const origin = req.headers.get('origin')
  if (origin === null) return true
  const own = new Set([url.origin])
  const host = req.headers.get('host')
  if (host) own.add(`${url.protocol}//${host}`)
  const fwdHost = req.headers.get('x-forwarded-host')
  if (fwdHost) own.add(`${req.headers.get('x-forwarded-proto') === 'https' ? 'https:' : url.protocol}//${fwdHost}`)
  return own.has(origin)
}

export function createPhoneGateway(o: {
  devices: PhoneDevices
  authToken?: string
  mainPort: number
  forward: (req: Request) => Response | Promise<Response>
}): (req: Request) => Promise<Response> {
  const { devices, authToken, mainPort, forward } = o

  async function pair(req: Request, url: URL): Promise<Response> {
    const name = deviceName(req.headers.get('user-agent') ?? undefined)
    const secure = isSecure(req, url)
    if (req.method === 'POST') {
      let code = ''
      try { code = String(((await req.json()) as { code?: unknown }).code ?? '') } catch {}
      const result = devices.redeem(code.trim(), name)
      if ('error' in result) return json({ error: result.error }, 400)
      return json({ ok: true }, 200, { 'set-cookie': deviceCookie(result.token, secure) })
    }
    const code = url.searchParams.get('code')
    if (!code) return redirect('/phone')
    const result = devices.redeem(code.trim(), name)
    if ('error' in result) return redirect(`/phone?pair=${result.error}`)
    return redirect('/phone', { 'set-cookie': deviceCookie(result.token, secure) })
  }

  return async (req) => {
    const url = new URL(req.url)
    const path = url.pathname
    const method = req.method.toUpperCase()

    if (!SAFE_METHODS.has(method) && !sameOrigin(req, url)) return json({ error: 'Forbidden' }, 403)
    if (path === '/' && (method === 'GET' || method === 'HEAD')) return redirect('/phone')
    if (path === '/pair' && (method === 'GET' || method === 'POST')) return pair(req, url)

    let deviceId: string | null = null
    if (path.startsWith('/api/')) {
      const authorization = req.headers.get('authorization') ?? undefined
      const device = devices.verify(deviceTokenFrom(req.headers.get('cookie') ?? undefined))
      // only the bearer form of the master token: the console's forge_token cookie is for the Mac's own console
      const master = !device && !!authToken && isAuthorized(authToken, authorization, undefined)
      if (!device && !master) return json({ error: 'Unauthorized' }, 401)
      deviceId = device ? device.id : ''
    }
    if (!phoneAllowed(method, path)) return json({ error: 'Not found' }, 404)

    const headers = new Headers()
    req.headers.forEach((value, name) => {
      if (!DROPPED_HEADERS.has(name) && !name.startsWith('x-forwarded-')) headers.set(name, value)
    })
    if (deviceId !== null) headers.set('x-forge-device', deviceId)
    const body = method === 'GET' || method === 'HEAD' ? undefined : await req.arrayBuffer()
    // a phone starts sessions that still ask before acting, and never creates projects
    if (path === '/api/cw/start' && body) {
      let start: { type?: unknown; skipPermissions?: unknown }
      try { start = JSON.parse(new TextDecoder().decode(body)) as typeof start } catch { return json({ error: 'A JSON body is required' }, 400) }
      if (!start || typeof start !== 'object') return json({ error: 'A JSON body is required' }, 400)
      if (start.skipPermissions === true || start.type === 'create') return json({ error: 'The phone starts sessions with permission prompts on' }, 403)
    }
    return forward(new Request(`http://127.0.0.1:${mainPort}${path}${url.search}`, { method, headers, body }))
  }
}
