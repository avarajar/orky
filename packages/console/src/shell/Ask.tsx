import { type FunctionComponent } from 'preact'
import { answer, act, choose, isBusy } from '../state/actions.js'
import { ANSWER_LABEL } from '../config/conversation.js'
import { waits, type SessionView } from '../state/live.js'
import { go, openId, setPane, toSession } from '../state/nav.js'
import { Kbd } from './pieces.js'
import { toolAsk } from '../config/words.js'

// What a session asks and the ways to answer it, for Home's front card and the session page.

export function askTitle(s: SessionView): string {
  const tool = s.ask?.tool
  if (s.state !== 'permission' || !tool) return s.says
  return toolAsk(tool)
}

// the agent's own screen has no tab: it opens only for what the page cannot answer
export function openAgentScreen(s: SessionView): void {
  if (openId.value !== s.id) go(toSession(s.id))
  if (s.harness === 'claude') setPane(s.id, { name: 'agent', open: true })
}
export const AgentScreenButton: FunctionComponent<{ s: SessionView; main?: boolean; label?: string }> = ({ s, main, label }) => (
  <button type="button" class={`o-btn ${main ? 'o-main' : 'o-bare'}`} onClick={() => openAgentScreen(s)}>{label ?? `Answer on ${s.harnessName}’s screen`}</button>
)

// brief: labels alone, for a card; the session page shows each option's detail
export const AnswerButtons: FunctionComponent<{ s: SessionView; brief?: boolean }> = ({ s, brief }) => {
  const ask = s.ask
  if (!ask || !waits(s)) return null
  const key = `ask ${s.id}`
  const off = isBusy(key)
  if (!ask.prompt) return <p class="o-sub">Reading what it asks</p>
  const menu = ask.prompt.menu
  if (menu) {
    // checkboxes are only answered on its screen
    if (menu.multi) return <AgentScreenButton s={s} main />
    const options = menu.options.filter(o => !o.typed)
    return (
      <>
        {options.map((o, i) => (
          <button key={o.index} type="button" class="o-btn" data-n={i + 1} disabled={off} title={brief ? o.detail : undefined} onClick={() => { void act(key, () => choose(s.id, o)) }}>
            {brief ? o.label : <span>{o.label}{o.detail && <small>{o.detail}</small>}</span>}<Kbd>{i + 1}</Kbd>
          </button>
        ))}
        {options.length < menu.options.length && <AgentScreenButton s={s} label="Something else" />}
      </>
    )
  }
  if (!ask.prompt.answers.length) return <AgentScreenButton s={s} main />
  return (
    <>
      {ask.prompt.answers.map((a, i) => (
        <button key={a} type="button" class={`o-btn ${i === 0 ? 'o-main' : ''}`} data-n={i + 1} disabled={off} onClick={() => { void act(key, () => answer(s.id, a)) }}>
          {ANSWER_LABEL[a]}<Kbd>{i + 1}</Kbd>
        </button>
      ))}
    </>
  )
}
