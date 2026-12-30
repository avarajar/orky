#!/usr/bin/env node
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { dirname, extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { Router, refuse } from './router.mjs'
import { PROJECT_IMAGE, buildWorld } from './data.mjs'
import { createCw } from './cw.mjs'

// Serves a built console over invented data: every endpoint is faked in memory and nothing on this machine is read or run.

const here = dirname(fileURLToPath(import.meta.url))
const consoleDir = resolve(here, '../..')
const { values } = parseArgs({ options: {
  dist: { type: 'string', default: join(consoleDir, 'dist') }, port: { type: 'string', default: '4870' }, host: { type: 'string', default: '127.0.0.1' },
  calm: { type: 'boolean', default: false }, help: { type: 'boolean', short: 'h', default: false },
} })
if (values.help) {
  console.log('node packages/console/scripts/demo/server.mjs [--dist <folder>] [--port 4870] [--host 127.0.0.1] [--calm]\n\n--calm  agents stay as they are until you do something, for screenshots')
  process.exit(0)
}

const dist = resolve(values.dist)
if (!existsSync(join(dist, 'index.html'))) {
  console.error(`No built console in ${dist}. Build it with: pnpm --filter @forge-dev/console build`)
  process.exit(1)
}

const world = buildWorld()
const image = join(here, 'checkout.png')
if (existsSync(image)) world.images.set(PROJECT_IMAGE, readFileSync(image))
const cw = createCw(world, { calm: values.calm })
const router = new Router()
cw.routes(router)
for (const file of readdirSync(here).filter(f => f.endsWith('.routes.mjs'))) (await import(`./${file}`)).default(router, world, cw)

/* ── The console's own files ── */

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.map': 'application/json',
}
const fileIn = (root, path) => {
  const file = resolve(root, `.${path}`)
  return (file.startsWith(root + sep) && existsSync(file) && statSync(file).isFile()) ? file : null
}
function page(path) {
  const found = fileIn(dist, path) ?? (path.startsWith('/shared/') ? fileIn(join(consoleDir, 'dist'), path) : null)
  if (found) return found
  if (extname(path)) return null
  const phone = join(dist, 'phone.html')
  return /^\/phone(\/|$)/.test(path) && existsSync(phone) ? phone : join(dist, 'index.html')
}

const server = createServer(async (req, res) => {
  const send = (status, type, body, headers = {}) => { res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', ...headers }); res.end(body) }
  try {
    const url = new URL(req.url, 'http://demo')
    if (url.pathname.startsWith('/api/')) {
      let out = await router.handle(req, url)
      if (!out) {
        console.warn(`[demo] no answer for ${req.method} ${url.pathname}`)
        out = refuse(404, 'The demo does not answer this')
      }
      const isJson = out.type.startsWith('application/json')
      return send(out.status, out.type, isJson ? JSON.stringify(out.body) : out.body, out.headers)
    }
    const file = page(decodeURIComponent(url.pathname))
    return file ? send(200, TYPES[extname(file)] ?? 'application/octet-stream', readFileSync(file)) : send(404, 'text/plain', 'Not found')
  } catch (err) {
    console.error(`[demo] ${req.method} ${req.url}: ${err.stack}`)
    if (!res.headersSent) send(500, 'application/json', JSON.stringify({ error: err.message }))
  }
})

/* ── Terminal and shell sockets ── */

const { WebSocketServer } = createRequire(join(consoleDir, '../core/package.json'))('ws')
const sockets = new WebSocketServer({ noServer: true })
server.on('upgrade', (req, socket, head) => {
  const match = /^\/ws\/(terminal|shell)\/([^/]+)\/([^/?]+)/.exec(req.url)
  if (!match) return socket.destroy()
  sockets.handleUpgrade(req, socket, head, (ws) => {
    ws.on('error', () => ws.terminate())
    const send = message => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message)) }
    const open = match[1] === 'terminal' ? cw.openTerminal : cw.openShell
    const view = open(decodeURIComponent(match[2]), decodeURIComponent(match[3]), send, code => ws.close(code))
    ws.on('message', (raw) => { try { view?.message(JSON.parse(raw)) } catch (err) { console.error(`[demo] ${err.stack}`) } })
    ws.on('close', () => view?.closed())
  })
})

server.on('error', (err) => { console.error(`[demo] ${err.message}`); process.exit(1) })
server.listen(Number(values.port), values.host, () => console.log(`Orky demo on http://localhost:${values.port}${values.calm ? ' (calm)' : ''}, console from ${dist}`))
