import { useEffect, useState } from 'preact/hooks'
import type { SubagentTranscript } from '@forge-dev/core'

const EVERY_MS = 3000

// one subagent's prompt, steps and answer; a running one keeps writing, a finished one is read once more in case the last reading was early
export function useSubagentTranscript(path: string, agent: string, done: boolean): { transcript: SubagentTranscript | null; missing: boolean } {
  const [transcript, setTranscript] = useState<SubagentTranscript | null>(null)
  const [missing, setMissing] = useState(false)

  useEffect(() => {
    let alive = true
    const load = async () => {
      if (document.visibilityState !== 'visible') return
      try {
        const res = await fetch(`/api/cw/subagents/${path}/${encodeURIComponent(agent)}`)
        const next = res.ok ? await res.json() as SubagentTranscript : null
        if (!alive) return
        if (next) setTranscript(next)
        setMissing(!next)
      } catch {
        // the next reading catches up
      }
    }
    void load()
    const timer = setInterval(() => { void load() }, EVERY_MS)
    const stop = done ? setTimeout(() => clearInterval(timer), EVERY_MS + 500) : undefined
    return () => { alive = false; clearInterval(timer); clearTimeout(stop) }
  }, [path, agent, done])

  return { transcript, missing }
}
