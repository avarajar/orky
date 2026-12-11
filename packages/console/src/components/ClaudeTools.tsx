import { type FunctionComponent } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { showToast } from '@forge-dev/ui'
import { inkOf, soft } from '../config/types.js'
import { errorText } from '../config/api.js'
import { labelStyle } from './Field.js'
import { disabledFor, loadMcpDefaults, loadedMcps, mcpDefaults, saveMcpDefaults, toggleMcp, toolsUrl, type LoadedMcp, type ToolsClaudeAi, type ToolsInfo } from '../config/mcps.js'

export { connectorPrefix, loadedMcps, mcpPrefix, toolsUrl } from '../config/mcps.js'
export type { LoadedMcp, ToolsClaudeAi, ToolsConnector, ToolsInfo, ToolsMcp, ToolsPlugin } from '../config/mcps.js'

// why the claude.ai connectors are missing, when they are
export function connectorsNote(claudeAi: ToolsClaudeAi | undefined): string | null {
  if (!claudeAi || claudeAi.state === 'ok') return null
  if (claudeAi.state === 'not_connected') return 'claude.ai connectors: this account is not signed in to claude.ai.'
  if (claudeAi.state === 'disabled') return 'claude.ai connectors are off in this account\'s settings.'
  return `claude.ai connectors could not be read: ${claudeAi.detail ?? claudeAi.state}.`
}

const mcpChip = (color: string, off: boolean) => ({
  fontSize: '11.5px',
  fontFamily: 'var(--mono)',
  padding: '2px 8px',
  borderRadius: '999px',
  border: off ? '1px dashed var(--hair-2)' : '1px solid transparent',
  background: off ? 'transparent' : soft(color),
  color: off ? 'var(--ink-3)' : inkOf(color),
  textDecoration: off ? 'line-through' : 'none',
  whiteSpace: 'nowrap' as const,
  cursor: 'pointer',
  transition: 'background .15s var(--ease), color .15s var(--ease)',
})

// one MCP as a switch; pending rings it while a live terminal still runs the other choice
export const McpChip: FunctionComponent<{ mcp: LoadedMcp; off: boolean; title: string; pending?: boolean; onClick: () => void }> = ({ mcp, off, title, pending, onClick }) => (
  <button
    type="button"
    aria-pressed={!off}
    title={title}
    onClick={onClick}
    class="inline-flex items-center"
    style={{ ...mcpChip(mcp.claudeAi ? '--purple' : '--teal', off), gap: '5px', ...(pending ? { outline: '1.5px solid var(--state-wait)', outlineOffset: '1px' } : {}) }}
  >
    {pending && <span aria-hidden="true" style={{ width: '6px', height: '6px', borderRadius: '50%', background: 'var(--state-wait)' }} />}
    {mcp.name}
  </button>
)

// what a new Claude Code session will have for this account and project, shown before it starts;
// a click on an MCP starts the session without its tools
export const ClaudeTools: FunctionComponent<{
  project: string
  account: string
  disabled: string[]
  // the whole list of MCPs turned off; set to the defaults each time the MCPs are read
  onChange: (disabled: string[]) => void
}> = ({ project, account, disabled, onChange }) => {
  const [tools, setTools] = useState<ToolsInfo | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!account) return
    let cancelled = false
    setLoading(true)
    Promise.all([
      fetch(toolsUrl(project, account)).then(r => r.json() as Promise<ToolsInfo>).catch(() => null),
      loadMcpDefaults(),
    ]).then(([result, names]) => {
      if (cancelled) return
      setTools(result)
      setLoading(false)
      // only the default MCPs load unless more are clicked on
      if (result) onChange(disabledFor(loadedMcps(result), 'defaults', names))
    })
    return () => { cancelled = true }
  }, [project, account])

  // the claude.ai connectors come from claude.ai, so a cold read takes a moment
  if (loading && !tools) {
    return (
      <div class="flex flex-col" style={{ gap: '6px' }} aria-busy="true">
        <span style={labelStyle}>Claude Code will load</span>
        <span class="flex items-center" style={{ gap: '7px', fontSize: '12px', color: 'var(--ink-3)' }}>
          <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: 'var(--ink-3)' }} />
          Reading MCPs and claude.ai connectors…
        </span>
      </div>
    )
  }
  if (!tools) return null
  const mcps = loadedMcps(tools)
  const plugins = tools.plugins.filter(p => p.enabled)
  const off = mcps.filter(m => disabled.includes(m.prefix)).length
  const note = connectorsNote(tools.claudeAi)
  const names = mcpDefaults.value
  const toggle = (prefix: string) => onChange(toggleMcp(disabled, prefix))
  // what is on now becomes the default for every new session
  const saveDefaults = async () => {
    const on = mcps.filter(m => !disabled.includes(m.prefix)).map(m => m.name)
    try {
      await saveMcpDefaults([...new Set(on)])
      showToast(on.length ? `New sessions load ${on.length} MCP${on.length === 1 ? '' : 's'} by default` : 'New sessions load no MCPs by default', 'success')
    } catch (err) {
      showToast(errorText(err), 'error')
    }
  }
  const sameAsDefaults = names !== undefined && disabledFor(mcps, 'defaults', names).sort().join() === [...disabled].sort().join()

  return (
    <div class="flex flex-col" style={{ gap: '6px', opacity: loading ? 0.55 : 1, transition: 'opacity .15s var(--ease)' }} aria-busy={loading}>
      <span style={labelStyle}>Claude Code will load</span>
      <div class="flex flex-wrap items-center" style={{ gap: '5px' }}>
        <span style={{ fontSize: '12px', color: 'var(--ink-3)', marginRight: '2px' }}>MCP</span>
        {mcps.length === 0 && <span style={{ fontSize: '12px', color: 'var(--ink-3)' }}>none</span>}
        {mcps.map(m => {
          const isOff = disabled.includes(m.prefix)
          return <McpChip key={m.prefix} mcp={m} off={isOff} title={`${m.title} · ${isOff ? 'click to load it' : 'click to start without it'}`} onClick={() => toggle(m.prefix)} />
        })}
      </div>
      {mcps.length > 0 && (
        <div class="flex flex-wrap items-center" style={{ gap: '4px 10px', fontSize: '11.5px', color: 'var(--ink-3)' }}>
          <span>Load</span>
          <button type="button" style={linkStyle} onClick={() => onChange(disabledFor(mcps, 'defaults', names))}>defaults{names ? ` (${names.length})` : ''}</button>
          <button type="button" style={linkStyle} onClick={() => onChange([])}>all</button>
          <button type="button" style={linkStyle} onClick={() => onChange(mcps.map(m => m.prefix))}>none</button>
          {!sameAsDefaults && <button type="button" style={{ ...linkStyle, color: 'var(--ink-2)' }} onClick={() => void saveDefaults()}>Make this the default</button>}
        </div>
      )}
      {plugins.length > 0 && (
        <div class="truncate" style={{ fontSize: '12px', color: 'var(--ink-3)' }} title={plugins.map(p => p.name).join(', ')}>
          {plugins.length} plugin{plugins.length === 1 ? '' : 's'} · <span style={{ color: 'var(--ink-2)' }}>{plugins.map(p => p.name).join(', ')}</span>
        </div>
      )}
      <span style={{ fontSize: '11.5px', color: 'var(--ink-3)' }}>
        {off > 0
          ? `${off} MCP off: the server still starts, Claude gets none of its tools. Kept when the task reopens.`
          : names ? 'Every default MCP loads. Purple ones are the account\'s claude.ai connectors.'
          : 'Click an MCP to start without it, then Make this the default. Purple ones are the account\'s claude.ai connectors.'}
      </span>
      {note && <span style={{ fontSize: '11.5px', color: 'var(--ink-3)' }}>{note}</span>}
    </div>
  )
}

const linkStyle = { padding: 0, border: 0, background: 'transparent', fontSize: '11.5px', color: 'var(--ink-3)', textDecoration: 'underline', textDecorationColor: 'var(--hair-2)', textUnderlineOffset: '2px', cursor: 'pointer' }
