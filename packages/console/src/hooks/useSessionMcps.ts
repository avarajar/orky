import { useEffect, useRef, useState } from 'preact/hooks'
import { requestJson } from '../config/api.js'
import { sessionMcpsUrl, type SessionMcps } from '../config/mcps.js'

// one session's MCP switches, read first and again each time its terminal connects
export function useSessionMcps(project: string, sessionDir: string, enabled: boolean, connected: boolean) {
  const [mcps, setMcps] = useState<SessionMcps | null>(null)
  const url = sessionMcpsUrl(project, sessionDir)
  const read = useRef(false)

  useEffect(() => {
    if (!enabled || (read.current && !connected)) return
    read.current = true
    let cancelled = false
    requestJson<SessionMcps>('GET', url)
      .then(r => { if (!cancelled) setMcps(r) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [url, enabled, connected])

  const save = async (disabledMcps: string[]): Promise<void> => {
    setMcps(await requestJson<SessionMcps>('PUT', url, { disabledMcps }))
  }
  return { mcps, save }
}
