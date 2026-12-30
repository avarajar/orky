import { type FunctionComponent } from 'preact'
import { useEffect, useRef } from 'preact/hooks'
import type { Terminal as XTerm } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'

// a plain window.open(url) lets the desktop app hand the link to the browser
function openLink(uri: string): void {
  if (/^https?:\/\//i.test(uri)) window.open(uri, '_blank', 'noopener')
}

interface TerminalProps {
  /** Static content to display (read-only) */
  content?: string
  /** SSE stream URL (read-only) */
  streamUrl?: string
  /** WebSocket URL for interactive mode (bidirectional) */
  wsUrl?: string
  /** Terminal height — ignored when wsUrl is set (uses 100% of parent) */
  height?: number
  /** Called when the PTY exits */
  onExit?: (code: number) => void
  /** Called when the terminal stops reconnecting */
  onGiveUp?: () => void
  /** Called when WebSocket connection state changes */
  onConnectionChange?: (connected: boolean) => void
  /** Called with every chunk written to the terminal */
  onOutput?: (data: string) => void
  /** Interactive mode: take keyboard focus whenever this turns true */
  focused?: boolean
  theme?: 'dark' | 'light'
  /** Filled with a function that pastes text into the terminal as typed input, never pressing Enter */
  pasteRef?: { current: ((text: string) => void) | null }
}

const MONO = 'ui-monospace, "SF Mono", SFMono-Regular, Menlo, monospace'

// the xterm palettes behind --term / --term-ink in theme.css; light is ink on paper
const DARK_THEME = {
  background: '#121213',
  foreground: '#E6E6EA',
  cursor: '#E6E6EA',
  selectionBackground: 'rgba(255,255,255,.2)',
}

const LIGHT_THEME = {
  background: '#FFFFFF',
  foreground: '#2A2A2E',
  cursor: '#2A2A2E',
  selectionBackground: 'rgba(0,0,0,.15)',
  black: '#2A2A2E',
  red: '#B3261E',
  green: '#1E6B35',
  yellow: '#80570A',
  blue: '#2E4A8C',
  magenta: '#8A2F8F',
  cyan: '#0B6B7D',
  white: '#6F6B62',
  brightBlack: '#6F6B62',
  brightRed: '#C4261D',
  brightGreen: '#16702E',
  brightYellow: '#8F5F00',
  brightBlue: '#2858B8',
  brightMagenta: '#7A3A9E',
  brightCyan: '#076A7D',
  brightWhite: '#2A2A2E',
}

const themeFor = (mode: 'dark' | 'light') => (mode === 'dark' ? DARK_THEME : LIGHT_THEME)

export const ForgeTerminal: FunctionComponent<TerminalProps> = ({
  streamUrl, content, wsUrl, height = 300, onExit, onGiveUp, onConnectionChange, onOutput, focused = true, theme = 'dark', pasteRef
}) => {
  const containerRef = useRef<HTMLDivElement>(null)
  const isInteractive = !!wsUrl

  // Stable refs for callbacks — prevents useEffect re-runs
  const onExitRef = useRef(onExit)
  onExitRef.current = onExit
  const onGiveUpRef = useRef(onGiveUp)
  onGiveUpRef.current = onGiveUp
  const onConnectionChangeRef = useRef(onConnectionChange)
  onConnectionChangeRef.current = onConnectionChange
  const onOutputRef = useRef(onOutput)
  onOutputRef.current = onOutput
  const themeRef = useRef(theme)
  themeRef.current = theme
  const focusedRef = useRef(focused)
  focusedRef.current = focused
  const termRef = useRef<XTerm | null>(null)

  useEffect(() => {
    if (termRef.current) termRef.current.options.theme = themeFor(theme)
  }, [theme])

  // xterm's paste wraps the text in bracketed paste when the program asked for it
  useEffect(() => {
    if (!pasteRef) return
    pasteRef.current = (text) => {
      termRef.current?.paste(text)
      termRef.current?.focus()
    }
    return () => { pasteRef.current = null }
  }, [pasteRef])

  useEffect(() => {
    if (isInteractive && focused) termRef.current?.focus()
  }, [focused, isInteractive])

  useEffect(() => {
    if (!containerRef.current) return

    let disposed = false
    let ws: WebSocket | null = null
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null
    let reconnectAttempt = 0
    const disposables: { dispose: () => void }[] = []

    const init = async () => {
      const { Terminal } = await import('@xterm/xterm')
      const { FitAddon } = await import('@xterm/addon-fit')
      const { WebLinksAddon } = await import('@xterm/addon-web-links')

      if (disposed) return

      const term = new Terminal({
        theme: themeFor(themeRef.current),
        fontSize: 13,
        fontFamily: MONO,
        convertEol: !isInteractive,
        disableStdin: !isInteractive,
        cursorBlink: isInteractive,
        scrollback: 10000,
        // OSC 8 hyperlinks (what Claude Code prints) open directly too, without xterm's confirm and blank window
        linkHandler: { activate: (_event, uri) => openLink(uri), allowNonHttpProtocols: false }
      })

      termRef.current = term
      const write = (data: string) => {
        term.write(data)
        onOutputRef.current?.(data)
      }

      const fitAddon = new FitAddon()
      term.loadAddon(fitAddon)
      // the default handler opens a blank window first, which the desktop app cannot hand to the browser
      term.loadAddon(new WebLinksAddon((_event, uri) => openLink(uri)))

      term.open(containerRef.current!)
      // Delay fit so the container has final dimensions from layout
      setTimeout(() => {
        fitAddon.fit()
        if (isInteractive && focusedRef.current) term.focus()
      }, 50)

      // Static content mode
      if (content && !isInteractive) {
        write(content)
      }

      // SSE stream mode
      let evtSource: EventSource | undefined
      if (streamUrl && !isInteractive) {
        evtSource = new EventSource(streamUrl)
        evtSource.addEventListener('output', (e) => {
          const { chunk } = JSON.parse(e.data)
          write(chunk)
        })
        evtSource.addEventListener('done', (e) => {
          const { exitCode } = JSON.parse(e.data)
          term.write(`\r\n\x1b[${exitCode === 0 ? '32' : '31'}m--- Exit code: ${exitCode} ---\x1b[0m\r\n`)
          evtSource?.close()
        })
      }

      // WebSocket interactive mode
      if (wsUrl && !disposed) {
        const connectWs = (url: string) => {
          if (disposed) return
          console.log('[ForgeTerminal] Connecting to:', url)
          ws = new WebSocket(url)
          const wsDisposables: { dispose: () => void }[] = []

          ws.onopen = () => {
            console.log('[ForgeTerminal] WebSocket OPEN')
            reconnectAttempt = 0
            onConnectionChangeRef.current?.(true)

            // Send current dimensions immediately so PTY matches terminal
            fitAddon.fit()
            const { cols, rows } = term
            ws!.send(JSON.stringify({ type: 'resize', cols, rows }))

            wsDisposables.push(term.onData((data: string) => {
              if (ws?.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ type: 'input', data }))
              }
            }))

            wsDisposables.push(term.onResize(({ cols, rows }: { cols: number; rows: number }) => {
              if (ws?.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ type: 'resize', cols, rows }))
              }
            }))
          }

          ws.onmessage = (evt) => {
            try {
              const msg = JSON.parse(evt.data)
              if (msg.type === 'output' || msg.type === 'scrollback') {
                write(msg.data)
              } else if (msg.type === 'exit') {
                term.write(`\r\n\x1b[33m--- Session ended (code ${msg.code}) ---\x1b[0m\r\n`)
                onExitRef.current?.(msg.code)
              } else if (msg.type === 'error') {
                term.write(`\r\n\x1b[31m--- Error: ${msg.message} ---\x1b[0m\r\n`)
              }
            } catch {}
          }

          ws.onclose = (evt) => {
            console.log('[ForgeTerminal] WebSocket CLOSE:', evt.code, evt.reason)
            wsDisposables.forEach(d => d.dispose())
            wsDisposables.length = 0
            onConnectionChangeRef.current?.(false)

            if (disposed) return
            // the server refused the session (pty-routes REFUSED_CLOSE_CODE), so reconnecting would only repeat the error
            if (evt.code === 4404) {
              term.write(`\r\n\x1b[31m--- Click Restart to try again. ---\x1b[0m\r\n`)
              onGiveUpRef.current?.()
            } else if (reconnectAttempt < 5) {
              const delay = Math.min(2000 * Math.pow(2, reconnectAttempt), 16000)
              reconnectAttempt++
              term.write(`\r\n\x1b[90m--- Reconnecting (attempt ${reconnectAttempt}/5)... ---\x1b[0m\r\n`)
              reconnectTimer = setTimeout(() => connectWs(url), delay)
            } else {
              term.write(`\r\n\x1b[31m--- Connection lost. Click Restart to try again. ---\x1b[0m\r\n`)
              onGiveUpRef.current?.()
            }
          }

          ws.onerror = (e) => {
            console.error('[ForgeTerminal] WebSocket error:', e)
          }
        }

        connectWs(wsUrl)
      }

      // Auto-fit on resize
      const observer = new ResizeObserver(() => {
        if (!disposed) fitAddon.fit()
      })
      observer.observe(containerRef.current!)

      disposables.push({
        dispose: () => {
          evtSource?.close()
          observer.disconnect()
          if (reconnectTimer) clearTimeout(reconnectTimer)
          if (ws) {
            disposed = true // prevent reconnect
            ws.close()
          }
          term.dispose()
          termRef.current = null
        }
      })
    }

    init()
    return () => {
      disposed = true
      disposables.forEach(d => d.dispose())
    }
  }, [streamUrl, content, wsUrl, isInteractive])

  const style = isInteractive
    ? { width: '100%', height: '100%' }
    : { width: '100%', height: `${height}px` }

  return (
    <div
      ref={containerRef}
      class="overflow-hidden"
      style={{ ...style, background: themeFor(theme).background }}
    />
  )
}
