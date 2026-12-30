import { WebSocketServer, WebSocket } from 'ws'
import type { Server } from 'node:http'
import type { PTYManager } from './pty-manager.js'
import type { CWReader } from './cw-reader.js'
import { takeSession } from './cw-start.js'
import { attachUpgrades, parseSessionPath, sessionSocketRoute, type UpgradeGuard } from './ws-upgrade.js'
import type { GeneralSessions } from './general-sessions.js'

// close code for a session the server will not open, so the client stops reconnecting
export const REFUSED_CLOSE_CODE = 4404

export { takeSession }

export function createTerminalWss(manager: PTYManager, reader: CWReader, { localOnly = true, authToken, general }: UpgradeGuard & { general?: GeneralSessions } = {}) {
  const wss = new WebSocketServer({ noServer: true })

  function wireWs(ws: WebSocket, sessionId: string, project: string, sessionDir: string) {
    const client = {
      send: (data: string) => {
        if (ws.readyState === WebSocket.OPEN) ws.send(data)
      },
      close: () => ws.close()
    }

    manager.attach(sessionId, client)

    ws.on('message', (raw: Buffer | string) => {
      try {
        const msg = JSON.parse(raw.toString())
        if (msg.type === 'input') {
          const ptySession = manager.get(sessionId)
          if (ptySession) ptySession.pty.write(msg.data)
        } else if (msg.type === 'resize') {
          if (msg.cols && msg.rows) manager.resize(sessionId, msg.cols, msg.rows)
        }
      } catch {}
    })

    ws.on('close', () => {
      console.log(`[pty-ws] Disconnected: ${project}/${sessionDir}`)
      manager.detach(sessionId, client)
    })
  }

  wss.on('connection', (ws: WebSocket, project: string, sessionDir: string) => {
    // ws emits 'error' for a malformed frame from the peer; with no listener Node throws it and the process exits
    ws.on('error', (err) => {
      console.error(`[pty-ws] Socket error on ${project}/${sessionDir}: ${err.message}`)
      ws.terminate()
    })
    console.log(`[pty-ws] Connected: ${project}/${sessionDir}`)

    const sessionId = `${project}::${sessionDir}`

    // Reattach to an already-running PTY even if session metadata is gone
    // (e.g. general sessions where session.json never exists on disk and
    //  pendingSessions was consumed on the first connect)
    if (manager.has(sessionId)) {
      wireWs(ws, sessionId, project, sessionDir)
      return
    }

    const taken = takeSession(reader, project, sessionDir, general)

    if (!taken) {
      console.log(`[pty-ws] Session not found: ${project}/${sessionDir}`)
      ws.send(JSON.stringify({ type: 'error', message: `Session not found: ${project}/${sessionDir}` }))
      ws.close(REFUSED_CLOSE_CODE)
      return
    }

    let ptySession: ReturnType<PTYManager['getOrCreate']> = null
    try {
      ptySession = manager.getOrCreate(project, sessionDir, taken.session, { isNew: taken.isNew })
    } catch (err) {
      // a session.json with missing or mistyped fields makes the launch command throw
      console.error(`[pty-ws] Could not launch ${project}/${sessionDir}: ${(err as Error).message}`)
    }
    if (!ptySession) {
      console.error(`[pty-ws] Failed to spawn terminal for: ${project}/${sessionDir}`)
      ws.send(JSON.stringify({ type: 'error', message: `Failed to start terminal for ${project}/${sessionDir}` }))
      ws.close(REFUSED_CLOSE_CODE)
      return
    }

    wireWs(ws, sessionId, project, sessionDir)
  })

  const route = sessionSocketRoute('terminal', wss)

  function attachToServer(server: Server) {
    attachUpgrades(server, [route], { localOnly, authToken })
  }

  return { wss, route, attachToServer }
}

// Slashes inside `sessionDir` (from branch-style task names like `task/form-header`,
// stored by CW as the nested dir `task-task/form-header`) must be percent-encoded
// by the client — otherwise the regex sees too many path segments and returns null.
export function parseTerminalUpgradeUrl(pathname: string): { project: string; sessionDir: string } | null {
  return parseSessionPath('terminal', pathname)
}
