import type { IncomingMessage, Server } from 'node:http'
import type { Duplex } from 'node:stream'
import { WebSocketServer, type WebSocket } from 'ws'
import { hasForwardedHeaders, isLocalRequest } from './origin-guard.js'
import { isAuthorized } from './auth.js'

export interface UpgradeGuard { localOnly?: boolean; authToken?: string }

// opens the socket when the path is its own; null leaves it to the next route
export type UpgradeRoute = (pathname: string) => ((request: IncomingMessage, socket: Duplex, head: Buffer) => void) | null

// a slash inside sessionDir must arrive percent-encoded, or the path has too many segments
export function parseSessionPath(kind: 'terminal' | 'shell', pathname: string): { project: string; sessionDir: string } | null {
  const match = pathname.match(/^\/ws\/([a-z]+)\/([^/]+)\/([^/]+)$/)
  if (!match || match[1] !== kind) return null
  try {
    return { project: decodeURIComponent(match[2]), sessionDir: decodeURIComponent(match[3]) }
  } catch {
    return null
  }
}

export function sessionSocketRoute(kind: 'terminal' | 'shell', wss: WebSocketServer): UpgradeRoute {
  return (pathname) => {
    const parsed = parseSessionPath(kind, pathname)
    if (!parsed) return null
    return (request, socket, head) => {
      wss.handleUpgrade(request, socket, head, (ws: WebSocket) => wss.emit('connection', ws, parsed.project, parsed.sessionDir))
    }
  }
}

// every WebSocket Orky serves passes the same origin, forwarded-header and token checks here
export function attachUpgrades(server: Server, routes: UpgradeRoute[], { localOnly = true, authToken }: UpgradeGuard = {}): void {
  server.on('upgrade', (request, socket, head) => {
    // a throw here runs outside any request handler and would end the process (`new URL('//', ...)` throws)
    try {
      // a proxied upgrade is not local: refused unless a token is set, and then it must carry it (below)
      const forwarded = hasForwardedHeaders((name) => {
        const value = request.headers[name]
        return Array.isArray(value) ? value.join(',') : value
      })
      if (localOnly && !isLocalRequest(request.headers.host, request.headers.origin, forwarded && !authToken)) {
        socket.destroy()
        return
      }
      // a terminal is a shell on this machine: with a token, it needs the same one as the API
      if (authToken && !isAuthorized(authToken, request.headers.authorization, request.headers.cookie)) {
        socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n')
        return
      }
      const { pathname } = new URL(request.url ?? '/', 'http://localhost')
      for (const route of routes) {
        const open = route(pathname)
        if (open) {
          open(request, socket, head)
          return
        }
      }
      socket.destroy()
    } catch {
      socket.destroy()
    }
  })
}
