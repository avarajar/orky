import type { FunctionComponent } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { signal } from '@preact/signals'
import type { CWSession, SessionState } from '@forge-dev/core'
import { loadedMcps, mcpChipState, needsRestart, toggleMcp } from '../config/mcps.js'
import { loadTools, phoneTools, restartSession, saveSessionMcps } from './store.js'

export const toolsSheetOpen = signal(false)

// where a claude.ai connector signs in again, for the account the session runs on
export const CONNECTORS_URL = 'https://claude.ai/settings/connectors'

// A session's tools on the phone: switch one on or off (Claude Code reads them when it starts, so it restarts),
// or open claude.ai to sign a connector in again. Installing new ones stays on the Mac.
export const ToolsSheet: FunctionComponent<{ session: CWSession; state: SessionState | null }> = ({ session, state }) => {
  const open = toolsSheetOpen.value
  const [restarting, setRestarting] = useState(false)
  const key = `${session.project}::${session.sessionDir ?? ''}`
  useEffect(() => { if (open) void loadTools(session) }, [open, key])
  const close = () => { toolsSheetOpen.value = false }

  const loaded = phoneTools.value[key]
  const tools = loaded?.tools ?? null
  const disabled = loaded?.mcps?.disabledMcps ?? []
  const launched = loaded?.mcps?.launched ?? null
  const connectors = new Map((tools?.claudeAi?.connectors ?? []).map(c => [c.name, c]))
  const pending = needsRestart(disabled, launched)

  const restart = async () => {
    setRestarting(true)
    try { if (await restartSession(session)) close() } finally { setRestarting(false) }
  }

  return <>
    <div class={open ? 'ph-scrim on' : 'ph-scrim'} onClick={close} />
    <div class={open ? 'ph-sheet on' : 'ph-sheet'} role="dialog" aria-modal="true" aria-label="Tools in this session">
      <div class="ph-grab" />
      <h3 class="ph-sheet-h">Tools in this session</h3>
      <div class="ph-hint">Claude Code reads them when it starts: a change restarts the session and keeps the conversation.</div>
      {!loaded ? <div class="ph-empty">Reading tools…</div> : !tools ? <div class="ph-empty">Could not read this session's tools.</div> : (
        <div class="ph-tools">
          {loadedMcps(tools).map(m => {
            const connector = m.claudeAi ? connectors.get(m.name) : undefined
            const chip = mcpChipState(m.prefix, disabled, launched)
            return (
              <div key={m.prefix} class={chip.pending ? 'ph-tool pend' : 'ph-tool'}>
                <div class="ph-tool-nm">
                  <b>{m.name} <span class={m.claudeAi ? 'ph-src ai' : 'ph-src'}>{m.claudeAi ? 'claude.ai' : m.title.split(' · ').pop()}</span></b>
                  <span>{connector?.status === 'needs_auth' ? 'needs sign-in' : chip.pending ? `${chip.on ? 'on' : 'off'} after restart` : chip.on ? 'on' : 'off for this session'}</span>
                </div>
                {connector?.status === 'needs_auth'
                  ? <a class="ph-link" href={CONNECTORS_URL} target="_blank" rel="noopener">Sign in ↗</a>
                  : <button class={chip.on ? 'ph-sw on' : 'ph-sw'} role="switch" aria-checked={chip.on} aria-label={`${m.name} ${chip.on ? 'on' : 'off'}`}
                      onClick={() => void saveSessionMcps(session, toggleMcp(disabled, m.prefix))} />}
              </div>
            )
          })}
        </div>
      )}
      {pending && (
        <div class="ph-apply">
          <p>{state === 'working' ? 'Restarting stops what the agent is doing right now.' : 'The agent is not busy, so a restart loses nothing.'}</p>
          <button class="ph-btn primary" style={{ width: '100%' }} disabled={restarting} onClick={restart}>{restarting ? 'Restarting…' : 'Restart to apply'}</button>
        </div>
      )}
    </div>
  </>
}
