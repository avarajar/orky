import { type FunctionComponent } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import type { FoundPullRequest, ProjectDecision, ProjectMaterial } from '@forge-dev/core'
import { fromWords, Thing } from '../components/Thing.js'
import { copyText } from '../config/api.js'
import { isTypingTarget } from '../config/lane.js'
import { isLink, LIMIT } from '../config/projectPage.js'
import { prStatus } from '../config/review.js'
import { ago, fullTitle, nameWords, plural } from '../config/words.js'
import { brainName, useKiokuChain } from '../hooks/useKioku.js'
import { stackParts, useProjectStack } from '../hooks/useProjectStack.js'
import { askTitle } from '../shell/Ask.js'
import { Composer } from '../shell/Composer.js'
import { Icon } from '../shell/Icon.js'
import { openActions, projectItems, repositoryOf } from '../shell/menus.js'
import { Fresh, Glyph, Growing, IconButton, KindIcon, SessionName, Sheet, stateWords, Tag } from '../shell/pieces.js'
import { showSessionsOf } from '../state/filters.js'
import { byUrgency, hasGit, showReview, needs, NO_PROJECT, projectOfId, sessionOf, sessionsIn, waits, type ProjectView, type SessionView, clock } from '../state/live.js'
import { dialog, focusKey, glide, go, lastProject, toPage, toSession } from '../state/nav.js'
import { draftOf, loadRepositories, repositories, setDraft } from '../state/actions.js'
import { addDecision, addFiles, addText, editPage, loadPage, pages, removeDecision, removeMaterial, savePage, unread, uploading, type PageEntry } from '../state/projectPages.js'
import { baseOf, instructions, instructionsLine, loadBase, loadInstructions, scopeKey } from '../state/projectSetup.js'

const SESSIONS_SHOWN = 8
const PRS_SHOWN = 6

// Enter ends a field of one line, and a pasted break is a space
const oneLine = (text: string) => text.replace(/\s*\n\s*/g, ' ')
const leaveOnEnter = (e: KeyboardEvent) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); (e.currentTarget as HTMLElement).blur() } }

// the keys go to what comes next in the list, without moving the page
function focusNext(e: MouseEvent, item: string): void {
  const now = (e.currentTarget as HTMLElement).closest(item)
  const next = now?.nextElementSibling ?? now?.previousElementSibling
  next?.querySelector<HTMLElement>('button, textarea')?.focus({ preventScroll: true })
}

// typed and not added yet, kept while you look somewhere else
function useKept(key: string): [string, (text: string) => void] {
  return [draftOf(key).text, text => setDraft(key, { text })]
}

/* ── What it waits on, before anything else ── */

const Asks: FunctionComponent<{ list: SessionView[] }> = ({ list }) => list.length === 0 ? null : (
  <section class="o-asks" aria-label="Waiting on you">
    {list.map(s => (
      <div key={s.id} class="o-askrow">
        <Glyph state={s.state} said />
        <div><b>{askTitle(s)}</b><small><SessionName s={s} />, {s.since}</small></div>
        <button type="button" class="o-btn o-main" aria-label={`${s.state === 'permission' ? 'Review' : 'Answer'}: ${askTitle(s)}`} onClick={() => go(toSession(s.id), { move: true })}>{s.state === 'permission' ? 'Review' : 'Answer'}</button>
      </div>
    ))}
  </section>
)

/* ── Decisions ── */

const Decision: FunctionComponent<{ project: string; d: ProjectDecision }> = ({ project, d }) => {
  const from = d.sessionDir ? sessionOf(`${project}::${d.sessionDir}`) : undefined
  return (
    <li>
      <p>{d.text}</p>
      <span class="o-dsrc">
        <time dateTime={new Date(d.at).toISOString()} title={new Date(d.at).toLocaleString()}>{ago(d.at, clock.value)}</time>
        {d.from && <>, {from ? <button type="button" onClick={() => go(toSession(from.id))}>{d.from}</button> : d.from}</>}
      </span>
      <IconButton class="o-rm" icon="x" label={`Remove the decision: ${d.text}`} hint="Remove" onClick={(e) => { focusNext(e, 'li'); removeDecision(project, d) }} />
    </li>
  )
}

const Decisions: FunctionComponent<{ project: string; list: ProjectDecision[] }> = ({ project, list }) => {
  const [text, setText] = useKept(`decide ${project}`)
  const add = () => {
    if (!text.trim()) return
    void addDecision(project, { text })
    setText('')
  }
  return (
    <section class="o-dec">
      <h2>Decisions</h2>
      <Growing k="decide" class="o-text o-edit o-add" label="Add a decision" placeholder={list.length ? 'Write a decision and press Enter' : 'Write one, or keep one from a conversation'} maxLength={LIMIT.decision} value={text} onText={setText} onEnter={add} />
      <ul>{list.map(d => <Decision key={d.id} project={project} d={d} />)}</ul>
    </section>
  )
}

/* ── Material ── */

const Piece: FunctionComponent<{ project: string; m: ProjectMaterial }> = ({ project, m }) => {
  const look = (e: MouseEvent) => {
    const ob = (e.currentTarget as HTMLElement).querySelector<HTMLElement>('.o-ob')
    if (ob) ob.style.viewTransitionName = 'obj'
    glide(() => {
      if (ob) ob.style.viewTransitionName = ''
      dialog.value = { type: 'look', project, material: m.id }
    })
  }
  const name = m.title || 'Note'
  return (
    <figure class="o-thing">
      <button type="button" class="o-rest" aria-label={`Look at ${name}`} onClick={look}><Thing project={project} m={m} /></button>
      <figcaption class="o-cap"><span class="o-ti">{name}</span><span class="o-read">{fromWords(m)}</span></figcaption>
      <span class="o-tools"><IconButton icon="x" label={`Remove ${name}`} hint="Remove" onClick={(e) => { focusNext(e, '.o-thing'); removeMaterial(project, m) }} /></span>
    </figure>
  )
}

const Material: FunctionComponent<{ project: string; list: ProjectMaterial[] }> = ({ project, list }) => {
  const [text, setText] = useKept(`material ${project}`)
  const pick = useRef<HTMLInputElement>(null)
  const coming = uploading.value[project] ?? 0
  const add = () => { if (addText(project, text)) setText('') }
  return (
    <section class="o-mat">
      <h2>Material</h2>
      <div class="o-things">
        <div class="o-thing o-blank">
          <div class="o-rest">
            <div class="o-ob o-note o-new" onClick={() => focusKey('add')}>
              <Growing k="add" label="Add material" placeholder="Write a note or paste a link" value={text} onText={setText} onEnter={add} />
            </div>
          </div>
          <div class="o-cap">
            {text.trim()
              ? <button type="button" class="o-txt" onClick={add}>{isLink(text) ? 'Add the link' : 'Add the note'}</button>
              : <button type="button" class="o-txt" onClick={() => pick.current?.click()}>Choose a file</button>}
            <span class="o-read" role="status">{coming ? `Adding ${plural(coming, 'image')}` : text.trim() ? 'Or press Enter' : 'Or drop or paste an image'}</span>
          </div>
          <input ref={pick} type="file" multiple hidden onChange={(e) => { addFiles(project, [...e.currentTarget.files ?? []], 'Chosen'); e.currentTarget.value = '' }} />
        </div>
        {list.map(m => <Piece key={m.id} project={project} m={m} />)}
      </div>
    </section>
  )
}

// a file or a link let go anywhere on the page, or pasted outside a field, is material
function useDrops(project: string, ready: boolean): boolean {
  const [over, setOver] = useState(false)
  useEffect(() => {
    if (!ready) return
    let depth = 0
    const free = () => dialog.value === null && !document.querySelector('[aria-modal="true"]')
    const ours = (e: DragEvent) => free() && ['Files', 'text/uri-list'].some(t => e.dataTransfer?.types.includes(t))
    const enter = (e: DragEvent) => { if (ours(e)) { e.preventDefault(); depth++; setOver(true) } }
    const move = (e: DragEvent) => { if (ours(e)) e.preventDefault() }
    const leave = () => { if (depth > 0 && --depth === 0) setOver(false) }
    const drop = (e: DragEvent) => {
      const taken = ours(e)
      depth = 0
      setOver(false)
      if (!taken || !e.dataTransfer) return
      e.preventDefault()
      const files = [...e.dataTransfer.files]
      if (files.length) return addFiles(project, files, 'Dropped')
      // the first line that is not a comment, as the format says
      const link = e.dataTransfer.getData('text/uri-list').split(/\r?\n/).find(l => l && !l.startsWith('#'))
      if (link) addText(project, link)
    }
    const paste = (e: ClipboardEvent) => {
      if (e.defaultPrevented || !free() || !e.clipboardData) return
      const files = [...e.clipboardData.files]
      const text = e.clipboardData.getData('text')
      // text copied from an office app comes with a picture of itself
      if (files.length && !(isTypingTarget(e.target) && text)) { e.preventDefault(); return addFiles(project, files, 'Pasted') }
      if (!isTypingTarget(e.target) && text.trim()) { e.preventDefault(); addText(project, text) }
    }
    addEventListener('dragenter', enter)
    addEventListener('dragover', move)
    addEventListener('dragleave', leave)
    addEventListener('drop', drop)
    addEventListener('paste', paste)
    return () => {
      removeEventListener('dragenter', enter)
      removeEventListener('dragover', move)
      removeEventListener('dragleave', leave)
      removeEventListener('drop', drop)
      removeEventListener('paste', paste)
    }
  }, [project, ready])
  return over
}

/* ── What the project has beside its page ── */

const SessionRow: FunctionComponent<{ s: SessionView }> = ({ s }) => (
  <li>
    <button type="button" class="o-prow" title={`${fullTitle(s)}. ${s.says}`} onClick={() => go(toSession(s.id))}>
      <Glyph state={s.state} />
      <span class="o-pt"><span class="o-cut"><SessionName s={s} /></span><small class="o-cut">{stateWords(s)}{s.kind === 'review' && `, ${s.ticket}`}</small></span>
      <Fresh s={s} />
      <span class="o-age">{s.since}</span>
    </button>
  </li>
)

const PullRow: FunctionComponent<{ s: SessionView; pr: FoundPullRequest }> = ({ s, pr }) => {
  const status = prStatus(pr)
  return (
    <li class="o-pull">
      <button type="button" class="o-prow" title={`Open its session: ${s.title}`} onClick={() => go(toSession(s.id))}>
        <span class="o-pt"><span class="o-cut">{pr.title}</span><small>#{pr.number} <Tag token={status.token}>{status.label}</Tag></small></span>
      </button>
      <a class="o-icon" href={pr.url} target="_blank" rel="noreferrer" title="Open on GitHub" aria-label={`Open pull request ${pr.number} on GitHub`}><Icon name="open" /></a>
    </li>
  )
}

const Beside: FunctionComponent<{ p: ProjectView; list: SessionView[] }> = ({ p, list }) => {
  const stack = useProjectStack(p.registered ? p.id : '')
  const chain = useKiokuChain(p.id)
  const ins = instructions.value[scopeKey('project', p.id)]?.view
  // one pull request may be in a task and in its review
  const prs = [...new Map(list.flatMap(s => s.prs.map((pr): [string, { s: SessionView; pr: FoundPullRequest }] => [pr.url, { s, pr }]))).values()]
    .sort((a, b) => Number(b.pr.state === 'OPEN') - Number(a.pr.state === 'OPEN') || b.pr.number - a.pr.number)
  const open = prs.filter(x => x.pr.state === 'OPEN').length
  return (
    <aside class="o-beside" aria-label="Its sessions and setup">
      <section>
        <h2>Sessions{list.length > 0 && <small>{list.length}</small>}</h2>
        {list.length > 0 ? <ul>{list.slice(0, SESSIONS_SHOWN).map(s => <SessionRow key={s.id} s={s} />)}</ul> : <p class="o-sub">None open. Start one below.</p>}
        <button type="button" class="o-txt o-allof" onClick={() => showSessionsOf(p.id)}>{list.length > SESSIONS_SHOWN ? `See all ${list.length}` : 'See them all'}</button>
      </section>
      {prs.length > 0 && (
        <section>
          <h2>Pull requests{open > 0 && <small>{open} open</small>}</h2>
          <ul>{prs.slice(0, PRS_SHOWN).map(x => <PullRow key={x.pr.url} {...x} />)}</ul>
        </section>
      )}
      {p.registered && (
        <section>
          <h2>Runs with</h2>
          <dl>
            <dt>Account</dt><dd><button type="button" onClick={() => { dialog.value = { type: 'setup', project: p.id, part: 'move' } }}>{p.account}</button></dd>
            <dt>Instructions</dt><dd><button type="button" onClick={() => { dialog.value = { type: 'instructions', kind: 'project', name: p.id } }}>{ins ? instructionsLine(ins) : 'Open'}</button></dd>
            <dt>Stack</dt><dd>{stack === undefined ? 'Looking at it' : stackParts(stack).join(', ') || 'Not recognised'}</dd>
            <dt>Memory</dt><dd><button type="button" onClick={() => { lastProject.value = p.id; go(toPage('memory')) }}>{chain.map(brainName).join(', then ') || 'None linked'}</button></dd>
          </dl>
        </section>
      )}
    </aside>
  )
}

/* ── The page ── */

const About: FunctionComponent<{ p: ProjectView }> = ({ p }) => {
  const repository = repositoryOf(p)
  const base = baseOf(p.id)
  return (
    <div class="o-about">
      {base && <button type="button" class="o-lk" title={`New tasks start here. ${p.folder}`} aria-label={`Base branch: ${base}`} onClick={() => { dialog.value = { type: 'setup', project: p.id, part: 'base' } }}><Icon name="branch" /><span class="o-mono">{base}</span></button>}
      {repository && <button type="button" class="o-lk" title={repository} onClick={() => copyText(repository, 'Repository link')}><Icon name="copy" />Copy repository link</button>}
    </div>
  )
}

const Page: FunctionComponent<{ p: ProjectView; entry: PageEntry; list: SessionView[] }> = ({ p, entry, list }) => {
  const { page } = entry
  const usual = nameWords(p.id)
  // an emptied name shows the usual one again only once you leave the field
  const [title, setTitle] = useState<string | null>(null)
  const nameIt = (text: string) => {
    setTitle(oneLine(text))
    editPage(p.id, { title: oneLine(text).trim() === usual ? '' : oneLine(text) })
  }
  return (
    <>
      <h1 class="o-sr">{p.title}</h1>
      <Growing class="o-text o-title o-edit" label="Project name" placeholder="Name this project" maxLength={LIMIT.title} value={title ?? (page.title || usual)} onText={nameIt} onBlur={() => setTitle(null)} onKeyDown={leaveOnEnter} />
      <Growing class="o-text o-goal o-edit" label="Goal" placeholder="One line on what it is for" maxLength={LIMIT.goal} value={page.goal} onText={text => editPage(p.id, { goal: oneLine(text) })} onKeyDown={leaveOnEnter} />
      <About p={p} />
      <div class="o-pagebody">
        <div class="o-main-col">
          <Asks list={list.filter(needs)} />
          <Growing class="o-text o-body o-edit" label="Brief" placeholder="Write what this is about" value={page.brief} onText={brief => editPage(p.id, { brief })} />
          {(page.leftOut || page.brief) && <Growing class="o-text o-out o-edit" label="Left out" placeholder="What it leaves out, for now" value={page.leftOut ?? ''} onText={leftOut => editPage(p.id, { leftOut })} />}
          <Decisions project={p.id} list={page.decisions} />
          <Material project={p.id} list={page.material} />
        </div>
        <Beside p={p} list={list} />
      </div>
    </>
  )
}

// a project whose page cannot be written: not in CW, not read yet, or refused
const Bare: FunctionComponent<{ p: ProjectView; list: SessionView[] }> = ({ p, list }) => {
  const problem = unread.value[p.id]
  return (
    <>
      <h1 class="o-title">{p.title}</h1>
      {p.registered ? <About p={p} /> : <p class="o-goal">This project is not in CW any more. Its sessions are still here.</p>}
      <div class="o-pagebody">
        <div class="o-main-col">
          <Asks list={list.filter(needs)} />
          {p.registered && (problem
            ? <div class="o-noread" role="alert"><p>Its page could not be read: {problem}</p><button type="button" class="o-btn" onClick={() => { void loadPage(p.id) }}>Try again</button></div>
            : <p class="o-sub" role="status">Reading its page</p>)}
        </div>
        <Beside p={p} list={list} />
      </div>
    </>
  )
}

const Loose: FunctionComponent<{ list: SessionView[] }> = ({ list }) => (
  <>
    <h1 class="o-title">No project</h1>
    <p class="o-goal">Conversations that belong to no project</p>
    <div class="o-loose">
      <Asks list={list.filter(needs)} />
      {list.length > 0 ? (
        <ul>
          {list.map(s => (
            <li key={s.id}>
              <button type="button" class="o-prow" onClick={() => go(toSession(s.id))}>
                <KindIcon kind={s.kind} />
                <span class="o-pt"><span class="o-cut"><SessionName s={s} /></span><small class="o-cut">{s.says}</small></span>
                <Fresh s={s} /><Glyph state={s.state} said /><span class="o-age">{s.since}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : <p class="o-sub">None open. Write below to start one.</p>}
    </div>
  </>
)

const inOrder = (a: SessionView, b: SessionView) => Number(waits(b)) - Number(waits(a)) || (waits(a) ? byUrgency(a, b) : Number(b.live) - Number(a.live) || b.at - a.at)

export const Project: FunctionComponent<{ id: string }> = ({ id }) => {
  const p = projectOfId(id)
  const loose = id === NO_PROJECT
  const known = Boolean(p?.registered)
  const entry = known ? pages.value[id] : undefined
  const list = [...sessionsIn(id)].sort(inOrder)
  const dropping = useDrops(id, Boolean(entry))
  // a paused session's pull requests are read once its project is opened
  const git = list.filter(hasGit).map(s => s.id).join(' ')
  useEffect(() => { for (const s of git ? git.split(' ') : []) showReview(s) }, [git])
  useEffect(() => {
    if (!known) return
    const read = () => { if (document.visibilityState === 'visible') void loadPage(id) }
    read()
    void loadBase(id)
    void loadInstructions('project', id).catch(() => {})
    if (!repositories.value[id]) void loadRepositories()
    document.addEventListener('visibilitychange', read)
    return () => {
      document.removeEventListener('visibilitychange', read)
      void savePage(id)
    }
  }, [id, known])
  if (!p) return null

  return (
    <main class={`o-view ${dropping ? 'o-dropping' : ''}`} tabIndex={-1}>
      <Sheet scroll={`project ${id}`} title={p.title} float={<Composer draft={id} project={id} label={loose ? 'Start a conversation' : `Start something in ${p.title}`} />} actions={(
        <>
          {entry?.problem && <button type="button" class="o-btn o-unsaved" title={`${entry.problem}. Press to try again`} onClick={() => { void savePage(id) }}>Not saved, try again</button>}
          <IconButton icon="all" label={loose ? 'Every conversation with no project' : 'Every session of this project'} onClick={() => showSessionsOf(id)} />
          {known && <IconButton icon="dots" label={`More for ${p.title}`} aria-haspopup="menu" onClick={e => openActions(e, p.id, projectItems(p))} />}
          {known && <button type="button" class="o-btn o-done" aria-label="Settings" title="Account, branch, instructions, repository" onClick={() => { dialog.value = { type: 'setup', project: id } }}><Icon name="gear" /><span class="o-lab">Settings</span></button>}
        </>
      )}>
        <article class="o-doc">{loose ? <Loose list={list} /> : entry ? <Page p={p} entry={entry} list={list} /> : <Bare p={p} list={list} />}</article>
      </Sheet>
    </main>
  )
}
