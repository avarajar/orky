import { type FunctionComponent } from 'preact'
import { useEffect, useLayoutEffect } from 'preact/hooks'
import { ago } from '../config/words.js'
import { AgentScreen, Pane, PaneTabs } from '../session/Pane.js'
import { firstPane, shownPane, tabsOf } from '../session/panes.js'
import { Reply } from '../session/Reply.js'
import { pageItems } from '../session/menu.js'
import { arrive } from '../session/run.js'
import { Talk } from '../session/Talk.js'
import { Icon } from '../shell/Icon.js'
import { openActions } from '../shell/menus.js'
import { Glyph, IconButton, KindTag, ProjectName, Sheet } from '../shell/pieces.js'
import { STATE_WORD, NO_PROJECT, needs, ready, sessionOf, type SessionView, clock } from '../state/live.js'
import { dialog, go, paneOf, setPane, toProject } from '../state/nav.js'

const Title: FunctionComponent<{ s: SessionView }> = ({ s }) => {
  const ticket = s.kind !== 'review' && s.ticket !== s.title ? s.ticket : ''
  const time = ago(s.at, clock.value)
  return (
    <>
      <h1 title={s.title}>{s.title}</h1>
      <div class="o-meta">
        {s.project !== NO_PROJECT && !s.project.startsWith('__') && <button type="button" title="Open the project (B)" onClick={() => go(toProject(s.project))}><ProjectName project={s.project} /></button>}
        <KindTag kind={s.kind} />
        <span class={`o-now o-st-${s.state}`}><Glyph state={s.state} />{s.live || s.archived || needs(s) ? STATE_WORD[s.state] : 'Paused'}{time && ` ${time}`}</span>
        {ticket && <span>{ticket}</span>}
        <span>{[s.harnessName, s.model].filter(Boolean).join(', ')}</span>
      </div>
    </>
  )
}

const Actions: FunctionComponent<{ s: SessionView; open: boolean }> = ({ s, open }) => {
  const tabs = tabsOf(s)
  const next = tabs.find(t => t.name === shownPane(s)) ?? tabs[0]
  return (
    <>
      {!open && tabs.length > 0 && <PaneTabs s={s} current={null} />}
      {!open && next && <IconButton class="o-only-s" icon={next.icon} k="openpane" label={`Open ${next.label.toLowerCase()}`} onClick={() => setPane(s.id, { name: next.name, open: true })} />}
      {!s.archived && s.kind !== 'login' && (
        <button type="button" class="o-btn o-done" data-k="finish" title="Close this session" aria-label="Mark as done" onClick={() => { dialog.value = { type: 'done', id: s.id } }}><Icon name="check" /><span class="o-lab">Mark as done</span></button>
      )}
      <IconButton icon="dots" k="more" label="More" onClick={e => openActions(e, s.title, pageItems(s))} />
    </>
  )
}

const Page: FunctionComponent<{ s: SessionView }> = ({ s }) => {
  const pane = paneOf(s.id)
  const talks = s.harness === 'claude' && s.kind !== 'create' && s.kind !== 'login'
  const open = pane.open && tabsOf(s).length > 0
  // chosen once, so it does not turn while you read it
  useEffect(() => { if (!pane.name) setPane(s.id, { name: firstPane(s) }) }, [s.id])
  // before the first answers every session looks paused
  const known = ready.value
  useLayoutEffect(() => (known ? arrive(s.id) : undefined), [s.id, known])
  const head = { title: <Title s={s} />, actions: <Actions s={s} open={open} /> }
  return (
    <main class={`o-view o-sess ${open ? 'o-with' : ''} ${open && pane.full ? 'o-full' : ''} ${talks ? '' : 'o-codex'}`} tabIndex={-1}>
      {talks
        ? <Sheet scroll={`talk ${s.id}`} end {...head} float={<Reply key={s.id} s={s} />}><Talk key={s.id} s={s} /></Sheet>
        : <Sheet scroll={`screen ${s.id}`} scrollClass="o-termscroll" {...head}><AgentScreen key={s.id} s={s} /></Sheet>}
      {open && <Pane s={s} />}
    </main>
  )
}

export const Session: FunctionComponent<{ id: string }> = ({ id }) => {
  const s = sessionOf(id)
  return s ? <Page s={s} /> : null
}
