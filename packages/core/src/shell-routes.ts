import { WebSocketServer, type WebSocket } from 'ws'
import { REFUSED_CLOSE_CODE } from './pty-routes.js'
import type { ShellManager, ShellView } from './shell-manager.js'
import { sessionSocketRoute } from './ws-upgrade.js'

export const SHELL_MAX_MESSAGE_BYTES = 1024 * 1024
// a view this far behind is cut off and reads the scrollback when it comes back
const MAX_BUFFERED_BYTES = 8 * 1024 * 1024
const RESTART_CLOSE_CODE = 1012

// WS /ws/shell/:project/:sessionDir; the upgrade itself is checked in ws-upgrade.ts
export function createShellWss(shells: ShellManager) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: SHELL_MAX_MESSAGE_BYTES })

  wss.on('connection', (ws: WebSocket, project: string, sessionDir: string) => {
    const view: ShellView = {
      send: (message) => {
        if (ws.readyState !== ws.OPEN) return
        if (ws.bufferedAmount > MAX_BUFFERED_BYTES) ws.terminate()
        else ws.send(JSON.stringify(message))
      },
      close: (reason) => ws.close(reason === 'refused' ? REFUSED_CLOSE_CODE : RESTART_CLOSE_CODE),
    }
    // with no listener a malformed or oversized frame ends the process
    ws.on('error', () => ws.terminate())
    ws.on('message', (raw) => shells.receive(project, sessionDir, view, raw.toString()))
    ws.on('close', () => shells.detach(project, sessionDir, view))

    const joined = shells.attach(project, sessionDir, view)
    if (!joined.ok) {
      view.send({ type: 'error', message: joined.error })
      view.close('refused')
    }
  })

  return { wss, route: sessionSocketRoute('shell', wss) }
}
