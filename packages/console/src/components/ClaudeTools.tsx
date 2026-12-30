import { type FunctionComponent } from 'preact'
import { showToast } from '@forge-dev/ui'
import { errorText } from '../config/api.js'
import { connectorsNote, disabledFor, loadedMcps, mcpDefaults, saveMcpDefaults, toggleMcp, type ToolsInfo } from '../config/mcps.js'
import { plural } from '../config/words.js'
import { Icon } from '../shell/Icon.js'

export { connectorsNote } from '../config/mcps.js'

const sameSet = (a: string[], b: string[]) => [...a].sort().join() === [...b].sort().join()

// what a new Claude Code session loads, each MCP a switch; undefined gives back the usual ones
export const ClaudeTools: FunctionComponent<{ tools: ToolsInfo; disabled: string[]; onChange: (disabled: string[] | undefined) => void }> = ({ tools, disabled, onChange }) => {
  const mcps = loadedMcps(tools)
  const usual = sameSet(disabledFor(mcps, 'defaults', mcpDefaults.value), disabled)
  const plugins = tools.plugins.filter(p => p.enabled)
  const note = connectorsNote(tools.claudeAi)
  const saveDefaults = async () => {
    const on = [...new Set(mcps.filter(m => !disabled.includes(m.prefix)).map(m => m.name))]
    try {
      await saveMcpDefaults(on)
      onChange(undefined)
      showToast(on.length ? `New sessions start with ${plural(on.length, 'MCP')}` : 'New sessions start with no MCPs', 'success')
    } catch (err) {
      showToast(errorText(err), 'error')
    }
  }
  return (
    <>
      <div class="o-cmh">
        <span>{mcps.length ? 'It starts with these MCPs' : 'This account has no MCPs'}</span>
        {mcps.length > 0 && (
          <>
            {usual
              ? <span class="o-usual">These are your usual ones</span>
              : <button type="button" class="o-txt" title="Every new session starts with these" onClick={() => { void saveDefaults() }}>Make these the usual ones</button>}
            {!usual && <button type="button" class="o-txt" onClick={() => onChange(undefined)}>Your usual ones</button>}
            <button type="button" class="o-txt" onClick={() => onChange([])}>All</button>
            <button type="button" class="o-txt" onClick={() => onChange(mcps.map(m => m.prefix))}>None</button>
          </>
        )}
      </div>
      <div class="o-pills" role="group" aria-label="MCPs">
        {mcps.map((m) => {
          const on = !disabled.includes(m.prefix)
          return <button key={m.prefix} type="button" class={`o-pill o-mc ${on ? 'o-on' : ''}`} title={m.title} aria-pressed={on} onClick={() => onChange(toggleMcp(disabled, m.prefix))}>{on && <Icon name="check" />}{m.name}</button>
        })}
      </div>
      {note && <p class="o-cnote">{note}</p>}
      {plugins.length > 0 && <p class="o-cnote">With {plural(plugins.length, 'plugin')}: {plugins.map(p => p.name).join(', ')}</p>}
    </>
  )
}
