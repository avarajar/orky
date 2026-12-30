import { type FunctionComponent } from 'preact'
import { formatSpan, roleHue, roleLabel, ROOM_STATE_WORD, subagentRoomState } from '../../config/agentRooms.js'
import { plural } from '../../config/words.js'
import { useNow } from '../../hooks/useNow.js'
import { useSubagentTranscript } from '../../hooks/useSubagents.js'
import { Prose } from '../../session/Prose.js'
import { stepText } from '../../session/conversation.js'
import { pathOf, sessionOf, subagents } from '../../state/live.js'
import { dialog, type Dialog } from '../../state/nav.js'
import { openAgentScreen } from '../Ask.js'
import { Dlg } from '../Dlg.js'

// what one subagent was asked, the tools it called and its answer, read from its own transcript as it goes
export const Agent: FunctionComponent<{ d: Extract<Dialog, { type: 'agent' }> }> = ({ d }) => {
  const now = useNow()
  const s = sessionOf(d.id)
  const agent = subagents.value[d.id]?.agents.find(a => a.id === d.agent)
  const done = !agent || agent.state === 'done'
  const { transcript, missing } = useSubagentTranscript(pathOf(d.id), d.agent, done)
  const close = () => { dialog.value = null }
  if (!s || !agent) return null
  const state = subagentRoomState(agent)
  const span = formatSpan((agent.endedAt ?? now) - agent.startedAt)
  const title = agent.description ?? roleLabel(agent.type)
  return (
    <Dlg title={title} onClose={close} class="o-agentdlg">
      <div class="o-dl">
        <h2>{title}</h2>
        <p class="o-agm" style={{ '--c': `var(${roleHue(agent.type)})` }}><i aria-hidden="true" />{roleLabel(agent.type)}, {ROOM_STATE_WORD[state].toLowerCase()}, {done ? `took ${span}` : span}, {plural(agent.toolUses, 'step')}</p>
        {state === 'perm' && (
          <div class="o-agask">
            <p>It wants to use <span class="o-mono">{[agent.tool?.name, agent.tool?.target].filter(Boolean).join(' ')}</span></p>
            <button type="button" class="o-btn o-main" onClick={() => { close(); if (!s.ask) openAgentScreen(s) }}>{s.ask ? 'Answer in the session' : 'Answer on its screen'}</button>
          </div>
        )}
        {!transcript && <p class="o-sub" role="status">{missing ? 'Its steps show up here once it writes them.' : 'Reading what it did'}</p>}
        {transcript?.prompt && <section><h3>What it was asked</h3><div class="o-said o-agp" tabIndex={0}><Prose text={transcript.prompt} /></div></section>}
        {transcript && (
          <section>
            <h3>What it did<small>{transcript.steps.length || 'Nothing yet'}</small></h3>
            <ol class="o-steps">{transcript.steps.map((x, i) => <li key={i}><span class="o-mono">{stepText(x.tool, x.target)}</span>{x.at !== null && <time class="o-age">{formatSpan(now - x.at)} ago</time>}</li>)}</ol>
          </section>
        )}
        {transcript?.answer && <section><h3>{done ? 'Its answer' : 'What it says so far'}</h3><div class="o-said"><Prose text={transcript.answer} /></div></section>}
        <div class="o-end"><button type="button" class="o-btn" data-first onClick={close}>Close</button></div>
      </div>
    </Dlg>
  )
}
