import { type FunctionComponent } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { signal } from '@preact/signals'
import type { FoundPullRequest } from '@forge-dev/core'
import { MergeDialog } from '../components/MergeDialog.js'
import { ModuleBanners } from '../components/ModuleBanners.js'
import { SourceMark } from '../components/SessionUpdates.js'
import { mergeBlocker, prStatus } from '../config/review.js'
import { newsOf, newsWords, type News } from '../config/sessionList.js'
import { ago, fullTitle, plural, type ViewState } from '../config/words.js'
import { AgentScreenButton, AnswerButtons, askTitle } from '../shell/Ask.js'
import { Composer } from '../shell/Composer.js'
import { openActions, sessionItems } from '../shell/menus.js'
import { Glyph, KindIcon, KindTag, ProjectName, SessionName, Sheet, Tag, tileOf } from '../shell/pieces.js'
import { noteAsk } from '../shell/keys.js'
import { act, draftOf, HOME_DRAFT, isBusy, replyKey, say, setDraft } from '../state/actions.js'
import { groupOf, hasGit, showReview, lost, markRead, needs, projectOfId, projects, ready, sessions, updateViews, waiting, type SessionView, clock } from '../state/live.js'
import { dialog, focusKey, glide, go, setPane, toPage, toProject, toSession } from '../state/nav.js'

// What waits on you first, then what is new, what is running and where you left off.

const VERB: Record<ViewState, string> = {
  permission: 'asks permission', question: 'asks a question', error: 'stopped on an error', unread: 'is ready for you', working: 'is working', idle: 'is quiet', done: 'is done',
}
const NEWS_SHOWN = 5
const LEFT_SHOWN = 6

// the waiting session brought to the front, else the first
const front = signal<string | null>(null)
// the card being answered in your own words
const own = signal<string | null>(null)

const moves = (s: SessionView) => ({ viewTransitionName: `it-${s.id.replace(/[^\w-]/g, '_')}` })
const menuOf = (s: SessionView) => (e: MouseEvent) => openActions(e, fullTitle(s), sessionItems(s))

function openUpdates(s: SessionView): void {
  go(toSession(s.id))
  setPane(s.id, { name: 'updates', open: true })
}

export const LostLine: FunctionComponent = () => lost.value
  ? <p class="o-lost" role="status">Orky is not answering, so what you see may be old. Open Orky and this page carries on by itself.</p>
  : null

const OwnWords: FunctionComponent<{ s: SessionView }> = ({ s }) => {
  const key = replyKey(s.id)
  const text = draftOf(key).text
  const close = () => {
    own.value = null
    setTimeout(() => focusKey('ownopen'))
  }
  const send = () => {
    const words = text.trim()
    if (!words) return focusKey('own')
    void act(`say ${s.id}`, async () => {
      await say(s.id, words)
      setDraft(key, { text: '' })
      own.value = null
    })
  }
  return (
    <div class="o-acts">
      <input class="o-field" data-k="own" value={text} placeholder="Answer in your own words" aria-label={`Answer ${fullTitle(s)}`} onInput={e => setDraft(key, { text: e.currentTarget.value })}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); send() }
          if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close() }
        }} />
      <button type="button" class="o-btn o-main" disabled={isBusy(`say ${s.id}`)} onClick={send}>Send</button>
      <button type="button" class="o-btn o-bare" onClick={close}>Cancel</button>
    </div>
  )
}

const Card: FunctionComponent<{ s: SessionView }> = ({ s }) => {
  const [merging, setMerging] = useState<FoundPullRequest | null>(null)
  const pr = !s.ask && s.kind === 'task' ? s.prs.find(p => p.state === 'OPEN' && !mergeBlocker(p)) : undefined
  const asks = s.state === 'permission' && s.ask
  const signature = `${s.id} ${s.at} ${s.state} ${s.ask?.detail ?? ''} ${s.ask?.question ?? ''}`
  useEffect(() => { noteAsk(signature) }, [signature])
  // whether its pull request can be merged is read once it is in front
  useEffect(() => { if (!s.ask && hasGit(s)) showReview(s.id) }, [signature])
  return (
    <article class="o-card" style={moves(s)} onContextMenu={menuOf(s)}>
      <div class="o-ct">
        <Glyph state={s.state} />
        <p><button type="button" class="o-pj" onClick={() => go(toProject(s.project))}>{projectOfId(s.project)?.title ?? s.project}</button> <span class={`o-st-${s.state}`}>{VERB[s.state]}</span></p>
        <KindTag kind={s.kind} /><span class="o-age">{s.since}</span>
      </div>
      <button type="button" class="o-big" data-row data-k={`say-${s.id}`} title="Open the session" onClick={() => go(toSession(s.id), { move: true })}>{askTitle(s)}</button>
      {asks ? <pre class="o-well" tabIndex={0} aria-label="What it wants to run">{asks.detail || asks.command || s.says}</pre> : null}
      <p class="o-ctx">{s.kind === 'review' && !s.title.includes(s.ticket.replace('PR ', '')) && `${s.ticket}, `}<SessionName s={s} /></p>
      {own.value === s.id && !s.ask ? <OwnWords s={s} /> : (
        <div class="o-acts">
          <AnswerButtons s={s} brief />
          {pr && <button type="button" class="o-btn o-main" data-n={1} title={pr.title} onClick={() => setMerging(pr)}>Merge #{pr.number}</button>}
          {!s.ask && (s.harness === 'claude'
            ? <button type="button" class={`o-btn ${pr ? '' : 'o-main'}`} data-n={pr ? 2 : 1} data-k="ownopen" onClick={() => { own.value = s.id; setTimeout(() => focusKey('own')) }}>Write an answer</button>
            : <AgentScreenButton s={s} main={!pr} />)}
          {s.fresh > 0 && <button type="button" class="o-btn" onClick={() => openUpdates(s)}>Read {plural(s.fresh, 'update')}</button>}
          {!s.ask && (s.state === 'unread' || s.state === 'question') && <button type="button" class="o-btn o-bare" onClick={() => markRead(s.id)}>Mark as read</button>}
        </div>
      )}
      {merging && <MergeDialog session={s.cw} pr={merging} onClose={() => setMerging(null)} />}
    </article>
  )
}

const Peek: FunctionComponent<{ s: SessionView; depth: number }> = ({ s, depth }) => {
  const bring = () => glide(() => {
    front.value = s.id
    own.value = null
    setTimeout(() => focusKey(`say-${s.id}`))
  })
  return (
    <button type="button" class={`o-peek o-d${Math.min(depth, 3)}`} data-row data-k={`peek-${s.id}`} style={{ ...moves(s), zIndex: 4 - depth }} aria-label={`${s.project} ${VERB[s.state]}. ${askTitle(s)} Bring it to the front`} onClick={bring} onContextMenu={menuOf(s)}>
      <Glyph state={s.state} /><span class="o-pj">{s.project}</span><KindIcon kind={s.kind} /><span class="o-t">{askTitle(s)}</span><span class="o-age">{s.since}</span>
    </button>
  )
}

const STACKED = 5
const Stack: FunctionComponent<{ list: SessionView[] }> = ({ list }) => {
  const first = list.find(s => s.id === front.value) ?? list[0]
  const rest = list.filter(s => s !== first)
  // an answered card leaves and the next one takes the keys it had
  const was = useRef(first.id)
  useEffect(() => {
    if (was.current !== first.id && document.activeElement === document.body) focusKey(`say-${first.id}`)
    was.current = first.id
  }, [first.id])
  return (
    <>
      <div class="o-stack">
        <Card key={first.id} s={first} />
        {rest.slice(0, STACKED).map((s, i) => <Peek key={s.id} s={s} depth={i + 1} />)}
      </div>
      {rest.length > STACKED && <p class="o-quiet">{rest.length - STACKED} more behind these. <button type="button" onClick={() => go({ v: 'sessions' })}>All sessions</button></p>}
    </>
  )
}

const Row: FunctionComponent<{ s: SessionView; says?: string }> = ({ s, says }) => (
  <button type="button" class={`o-w o-hue-${tileOf(s.project).hue}`} data-row data-k={`w-${s.id}`} style={s.state === 'working' ? moves(s) : undefined} title={fullTitle(s)} onClick={() => go(toSession(s.id))} onContextMenu={menuOf(s)}>
    <Glyph state={s.state} said /><ProjectName project={s.project} /><KindIcon kind={s.kind} /><span class="o-t"><SessionName s={s} />{says && `. ${says}`}</span>
    {s.state !== 'working' && s.pr && <Tag token={prStatus(s.pr).token}>{prStatus(s.pr).label}</Tag>}
    <span class="o-age">{s.since}</span>
  </button>
)

const NewsRow: FunctionComponent<{ news: News }> = ({ news }) => {
  const { s, update } = news
  return (
    <button type="button" class="o-w" data-row title={update?.body ? update.body.slice(0, 300) : fullTitle(s)} onClick={() => openUpdates(s)} onContextMenu={menuOf(s)}>
      <span class={`o-src o-m-${update?.source ?? 'any'}`}>{update ? <SourceMark source={update.source} /> : <Glyph state="unread" />}</span>
      <ProjectName project={s.project} /><span class="o-t">{newsWords(news)}</span><span class="o-age">{update ? ago(Date.parse(update.at), clock.value) : ''}</span>
    </button>
  )
}

const Welcome: FunctionComponent = () => (
  <section class="o-hello">
    <p class="o-goal">Orky runs your coding agents and shows here what waits on you. Add a project to start.</p>
    <div class="o-acts">
      <button type="button" class="o-btn o-main" onClick={() => { dialog.value = { type: 'add-project' } }}>Add a project</button>
      <button type="button" class="o-btn" onClick={() => go(toPage('accounts'))}>Sign in to an agent</button>
    </div>
  </section>
)

export const Home: FunctionComponent = () => {
  const list = waiting.value
  const open = sessions.value.filter(s => !s.archived)
  const work = open.filter(s => s.state === 'working')
  const left = open.filter(s => groupOf(s) === 'quiet').sort((a, b) => b.at - a.at).slice(0, LEFT_SHOWN)
  const news = newsOf(open, updateViews.value)
  const first = ready.value && !lost.value && !open.length && !projects.value.some(p => p.registered)
  const head = !ready.value ? 'Home' : first ? 'Welcome to Orky' : !list.length ? 'Nothing waits on you' : list.some(needs) ? 'Waiting on you' : 'Ready for you'
  const leftIds = left.filter(hasGit).map(s => s.id).join(' ')
  useEffect(() => { for (const id of leftIds.split(' ')) if (id) showReview(id) }, [leftIds])

  return (
    <main class="o-view o-start" tabIndex={-1} aria-label="Home">
      <Sheet scroll="home" title={head} float={ready.value && <Composer draft={HOME_DRAFT} label="Start something new" />}>
        <div class="o-col">
          <h1>{head}</h1>
          <LostLine />
          {!ready.value && <p class="o-quiet" role="status">Reading your sessions</p>}
          {first && <Welcome />}
          {list.length > 0 && <Stack list={list} />}
          {news.length > 0 && (
            <section class="o-work">
              <h2>New on your tickets</h2>
              {news.slice(0, NEWS_SHOWN).map(n => <NewsRow key={`${n.s.id} ${n.update?.id ?? ''}`} news={n} />)}
              {news.length > NEWS_SHOWN && <p class="o-quiet">{news.length - NEWS_SHOWN} more, inside their sessions.</p>}
            </section>
          )}
          {work.length > 0 && (
            <section class="o-work"><h2>Working</h2>{work.map(s => <Row key={s.id} s={s} says={s.says} />)}</section>
          )}
          {left.length > 0 && (
            <section class="o-work">
              <h2>Where you left off</h2>
              {left.map(s => <Row key={s.id} s={s} />)}
              <p class="o-quiet"><button type="button" onClick={() => go({ v: 'sessions' })}>All sessions</button></p>
            </section>
          )}
          <div class="o-banners"><ModuleBanners /></div>
        </div>
      </Sheet>
    </main>
  )
}
