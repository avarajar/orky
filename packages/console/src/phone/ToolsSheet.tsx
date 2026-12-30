import type { FunctionComponent } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { signal } from '@preact/signals'
import type { CWSession, SessionState } from '@forge-dev/core'
import { loadedMcps, mcpChipState, needsRestart, toggleMcp, CONNECTORS_URL } from '../config/mcps.js'
import { PhoneSheet } from './bits.js'
import { loadTools, phoneTools, restartSession, saveSessionMcps } from './store.js'

export const toolsSheetOpen = signal(false)

// where a claude.ai connector signs in again, for the account the session runs on

// A session's tools on the phone: switch one on or off (Claude Code reads them when it starts, so it restarts),
// or open claude.ai to sign a connector in again. Installing new ones stays on the Mac.
export const ToolsSheet: FunctionComponent<{ session: CWSession; state: SessionState | null }> = ({ session, state }) => {
  const open = toolsSheetOpen.value
  const [restarting, setRestarting] = useState(false)
  const key = `${session.project}::${session.sessionDir ?? ''}`
  useEffect(() => { if (open) void loadTools(session) }, [open, key])
  useEffect(() => () => { toolsSheetOpen.value = false }, [])
  const close = () => { toolsSheetOpen.value = false }

  const loaded = phoneTools.value[key]
  const tools = loaded?.tools ?? null
  const disabled = loaded?.mcps?.disabledMcps ?? []
  const launched = loaded?.mcps?.launched ?? null
  const connectors = new Map((tools?.claudeAi?.connectors ?? []).map(c => [c.name, c]))
  const pending = needsRestart(disabled, launched)
  const mcps = tools ? loadedMcps(tools) : []

  const restart = async () => {
    setRestarting(true)
    try { if (await restartSession(session)) close() } finally { setRestarting(false) }
  }

  return (
    <PhoneSheet open={open} title="Tools in this session" onClose={close}>
      <p class="ph-note">Claude Code reads them when it starts. A change restarts the session and keeps the conversation.</p>
      {!loaded ? <p class="ph-empty">Reading tools</p> : !tools ? <p class="ph-empty">Could not read this session's tools</p> : mcps.length === 0 ? <p class="ph-empty">This session has no tools of its own</p> : (
        <div class="ph-group">
          {mcps.map(m => {
            const signIn = m.claudeAi && connectors.get(m.name)?.status === 'needs_auth'
            const chip = mcpChipState(m.prefix, disabled, launched)
            return (
              <div key={m.prefix} class="ph-row still">
                <span class="ph-row-t">
                  <b>{m.name}</b>
                  <small>{m.claudeAi ? 'claude.ai' : m.title.split(' · ').pop()}, {signIn ? 'needs sign-in' : chip.pending ? <span class="wait">{chip.on ? 'on' : 'off'} after restart</span> : chip.on ? 'on' : 'off for this session'}</small>
                </span>
                {signIn
                  ? <a class="ph-txt" href={CONNECTORS_URL} target="_blank" rel="noopener">Sign in</a>
                  : <button type="button" class={chip.on ? 'ph-sw on' : 'ph-sw'} role="switch" aria-checked={chip.on} aria-label={m.name}
                      onClick={() => void saveSessionMcps(session, toggleMcp(disabled, m.prefix))} />}
              </div>
            )
          })}
        </div>
      )}
      {pending && (
        <div class="ph-sheet-end">
          <p class="ph-note">{state === 'working' ? 'Restarting stops what the agent is doing right now.' : 'The agent is not busy, so a restart loses nothing.'}</p>
          <button type="button" class="ph-btn main" disabled={restarting} onClick={() => void restart()}>{restarting ? 'Restarting' : 'Restart to apply'}</button>
        </div>
      )}
    </PhoneSheet>
  )
}
