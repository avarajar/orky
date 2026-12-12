import type { ComponentChildren } from 'preact'
import { useCallback, useEffect, useState } from 'preact/hooks'
import { definePanel, type PanelClient, type PanelProps } from '@forge-dev/sdk'
import { ActionButton, Badge, EmptyState } from '@forge-dev/ui'
import type { Issue, Reading, ReleaseReading, State } from './reader'
import { sectionUrl, type IssueSession } from './sessions'
import { ago, byLane, countdown, daysUntil, isClosed, PLACES, toneOf, verdict, type Lane } from './labels'

const soft = (token: string, pct = 18) => `color-mix(in srgb, var(${token}) ${pct}%, transparent)`
const meta = { fontSize: '12px', color: 'var(--ink-3)' }
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

const LANES: Array<{ key: Lane; title: string; empty: string }> = [
  { key: 'yours', title: 'On you', empty: 'Nothing waiting on you in this release.' },
  { key: 'waiting', title: 'Waiting on others', empty: '' },
  { key: 'done', title: 'Done', empty: '' },
]

function useReleases(forge: PanelClient) {
  const [state, setState] = useState<State | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const load = useCallback(async () => {
    try {
      setState(await forge.route<State>('/state'))
      setError(null)
    } catch (e) {
      setError(message(e))
    }
  }, [forge])

  useEffect(() => {
    forge.action<State>('read-if-stale').then(s => s && setState(s)).catch(() => load())
  }, [forge, load])

  // a reading in progress is polled; otherwise a slow poll keeps the Resume buttons in step with the task list
  const inFlight = state?.inFlight === true
  useEffect(() => {
    const id = setInterval(() => { if (document.visibilityState === 'visible') void load() }, inFlight ? 3000 : 20_000)
    return () => clearInterval(id)
  }, [load, inFlight])

  const refresh = useCallback(async () => {
    setRefreshing(true)
    try {
      const s = await forge.action<State>('refresh')
      if (s) setState(s)
    } catch {
      await load()
    } finally {
      setRefreshing(false)
    }
  }, [forge, load])

  return { state, error, refresh, reading: refreshing || inFlight }
}

const dayOf = (release: ReleaseReading) => (release.due ? new Date(`${release.due}T00:00:00`) : null)
const longDate = (d: Date) => d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

// where a release's facts come from, each a link to its source
function Sources({ release, trackerUrl, trackerRead }: { release: ReleaseReading; trackerUrl: string | null; trackerRead: boolean }) {
  const date = dayOf(release)
  const link = (href: string | undefined, children: ComponentChildren, tone: string) => (
    <a href={href} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '6px 12px 6px 8px', borderRadius: '10px', background: soft(tone, 12), boxShadow: `inset 0 0 0 1px ${soft(tone, 30)}`, color: 'var(--ink)', fontSize: '12.5px', textDecoration: 'none' }}>
      {children}
    </a>
  )
  const mark = (letter: string, tone: string) => <b style={{ display: 'grid', placeItems: 'center', width: '20px', height: '20px', borderRadius: '6px', background: `var(${tone})`, color: 'var(--on-state)', font: '700 11px/1 var(--serif)' }}>{letter}</b>
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
      {release.linear
        ? link(release.linear.url, <>{mark('L', '--indigo')}<span>Linear release</span><span style={{ color: 'var(--ink-2)' }}>{release.linear.stage ?? 'open'}</span></>, '--indigo')
        : <span style={{ ...meta, alignSelf: 'center' }}>Not in Linear yet</span>}
      {trackerUrl && link(trackerRead ? sectionUrl(trackerUrl, release.version, Boolean(release.target)) : trackerUrl, <>{mark('N', '--ink-2')}<span>Notion tracker</span><span style={{ color: 'var(--ink-2)' }}>{!trackerRead ? 'could not be read' : release.target ? `target ${date ? longDate(date) : release.target}` : 'not listed yet'}</span></>, '--ink-2')}
    </div>
  )
}

function Meter({ issues }: { issues: Issue[] }) {
  return (
    <div style={{ display: 'flex', gap: '3px', height: '10px' }} aria-hidden="true">
      {issues.map(i => <i key={i.id} title={`${i.id}: ${i.status}`} style={{ flex: 1, borderRadius: '3px', background: `var(${toneOf(i)})` }} />)}
    </div>
  )
}

// the three places that should all name an issue of the release; one not read says nothing
const missing = (issue: Issue) => PLACES.filter(p => issue.places?.[p.key] === false)

function Places({ issue, release }: { issue: Issue; release: ReleaseReading }) {
  const known = PLACES.filter(p => issue.places?.[p.key] !== undefined)
  const said = verdict(issue.places)
  if (!known.length || !said) return null
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' }}>
      <span style={{ fontSize: '11.5px', fontWeight: 600, marginRight: '4px', color: said.ok ? 'var(--green)' : 'var(--orange)' }}>{said.text}</span>
      {known.map(p => {
        const here = issue.places![p.key]!
        const tone = here ? '--green' : '--orange'
        return (
          <span key={p.key} title={`${here ? 'In' : 'Not in'} ${p.where(release)}`} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '1px 7px', borderRadius: '7px', fontSize: '11px', color: here ? 'var(--ink-3)' : 'var(--orange)', background: soft(tone, here ? 8 : 14) }}>
            <span aria-hidden="true" style={{ color: `var(${tone})` }}>{here ? '✓' : '✗'}</span>{p.name}
          </span>
        )
      })}
    </span>
  )
}

function IssueRow({ issue, release, session, onOpen, onStart }: { issue: Issue; release: ReleaseReading; session?: IssueSession; onOpen: () => void; onStart: () => void }) {
  const tone = toneOf(issue)
  const done = isClosed(issue)
  const hint = session ? (session.done ? 'Closed in Orky' : 'Open in Orky') : done ? '' : 'No session yet'
  return (
    <div class="sticker-host" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', alignItems: 'center', gap: '14px', padding: '12px 14px', borderRadius: '14px', background: 'var(--card)', boxShadow: 'var(--shadow-s)', opacity: done && !session ? 0.72 : 1 }}>
      <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
          <span class="sticker" style={{ '--c': `var(${tone})`, height: '22px', fontSize: '11.5px', flexShrink: 0 }}>{issue.status}</span>
          <a href={issue.url} target="_blank" rel="noreferrer" title="Open in Linear" style={{ color: 'var(--ink-2)', fontSize: '12.5px', fontWeight: 600, textDecoration: 'none', flexShrink: 0 }}>{issue.id}</a>
        </div>
        <div style={{ fontSize: '14px', lineHeight: 1.35, color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textDecoration: issue.statusType === 'canceled' ? 'line-through' : 'none' }}>{issue.title}</div>
        <div style={{ ...meta, display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <Places issue={issue} release={release} />
          {issue.project && <span>{issue.project}</span>}
          {issue.priority && issue.priority !== 'No priority' && <span>{issue.priority} priority</span>}
          {issue.updatedAt && <span>updated {ago(issue.updatedAt)}</span>}
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '6px' }}>
        {session
          ? <ActionButton size="sm" variant={session.done ? 'secondary' : 'primary'} label={session.done ? 'Reopen' : 'Resume'} onClick={onOpen} />
          : !done && <ActionButton size="sm" variant="secondary" label="Start" onClick={onStart} />}
        {hint && <span style={{ fontSize: '11px', color: 'var(--ink-3)' }}>{hint}</span>}
      </div>
    </div>
  )
}

interface Ctx { reading: Reading; sessions: Record<string, IssueSession>; trackerUrl: string | null; forge: PanelClient }

function Lanes({ lanes, ctx, release }: { lanes: Record<Lane, Issue[]>; ctx: Ctx; release: ReleaseReading }) {
  const { sessions, forge, reading } = ctx
  const project = reading.project
  return (
    <>
      {LANES.map(({ key, title, empty }) => (lanes[key].length > 0 || empty) && (
        <section key={key} style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <h3 style={{ margin: '6px 2px 2px', display: 'flex', alignItems: 'baseline', gap: '10px', font: '600 18px/1.2 var(--serif)', letterSpacing: '-0.01em', color: 'var(--ink)' }}>
            {title}<span style={{ fontSize: '13px', fontWeight: 500, color: 'var(--ink-3)' }}>{lanes[key].length}</span>
          </h3>
          {lanes[key].length === 0 && <p style={{ ...meta, margin: '0 2px' }}>{empty}</p>}
          {lanes[key].map(i => {
            const session = sessions[i.id]
            return <IssueRow key={i.id} issue={i} release={release} session={session} onOpen={() => session && forge.openSession(project, session.sessionDir)} onStart={() => forge.startTask(project, i.id)} />
          })}
        </section>
      ))}
    </>
  )
}

function NextRelease({ release, ctx }: { release: ReleaseReading; ctx: Ctx }) {
  const date = dayOf(release)
  const days = date && daysUntil(date)
  const issues = release.issues ?? []
  const lanes = byLane(issues)
  const gaps = issues.filter(i => missing(i).length > 0).length
  return (
    <>
      <section style={{ position: 'relative', overflow: 'hidden', display: 'flex', flexDirection: 'column', gap: '18px', padding: '26px 28px 24px', borderRadius: '22px', background: 'var(--card)', boxShadow: 'var(--shadow-m)' }}>
        <div class="aurora" aria-hidden="true" />
        <div style={{ position: 'relative', display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: '20px', flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontSize: '13px', color: 'var(--ink-2)', marginBottom: '6px' }}>Next release</div>
            <div style={{ font: '700 clamp(52px, 8vw, 76px)/0.9 var(--serif)', letterSpacing: '-0.04em', color: 'var(--ink)' }}>{release.version}</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            {days !== null && days !== undefined
              ? <>
                  <span class="led lg" style={{ '--lc': days <= 3 ? 'var(--state-wait)' : 'var(--led-ink)', minWidth: '64px', height: '52px', fontSize: '38px' }}>{days}</span>
                  <span style={{ fontSize: '13px', lineHeight: 1.35, color: 'var(--ink-2)' }}>{days === 1 ? 'day' : 'days'} to<br /><b style={{ color: 'var(--ink)', fontWeight: 600 }}>{date && longDate(date)}</b></span>
                </>
              : <span style={{ fontSize: '13px', color: 'var(--ink-2)' }}>{release.target ? `Target ${release.target} has passed` : 'No target date yet'}</span>}
          </div>
        </div>
        <div style={{ position: 'relative' }}><Sources release={release} trackerUrl={ctx.trackerUrl} trackerRead={ctx.reading.tracker} /></div>
        {release.issues !== null && issues.length > 0 && (
          <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <Meter issues={[...lanes.yours, ...lanes.waiting, ...lanes.done]} />
            <div style={{ ...meta, display: 'flex', gap: '16px', flexWrap: 'wrap' }}>
              <span><b style={{ color: 'var(--ink)' }}>{issues.length}</b> {issues.length === 1 ? 'issue is' : 'issues are'} yours{release.linear?.issueCount !== undefined ? `, of ${release.linear.issueCount} in the Linear release` : ''}</span>
              <span style={{ color: 'var(--blue)' }}>{lanes.yours.length} on you</span>
              <span style={{ color: 'var(--purple)' }}>{lanes.waiting.length} waiting on others</span>
              <span style={{ color: 'var(--green)' }}>{lanes.done.length} done</span>
              {gaps > 0 && <span style={{ color: 'var(--orange)' }} title="The Linear release, its label and the Notion tracker should all name these">{gaps} missing from the Linear release, the label or Notion</span>}
            </div>
          </div>
        )}
      </section>
      {release.issues === null
        ? <p style={meta}>Your Linear issues in this release could not be read. Read now tries again.</p>
        : issues.length === 0
          ? <p style={{ fontSize: '13px', color: 'var(--ink-2)' }}>None of this release's issues{release.label ? `, or those labelled ${release.label},` : ''} are assigned to you.</p>
          : <Lanes lanes={lanes} ctx={ctx} release={release} />}
    </>
  )
}

function LaterRelease({ release, ctx }: { release: ReleaseReading; ctx: Ctx }) {
  const date = dayOf(release)
  const left = date && countdown(date)
  const issues = release.issues ?? []
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '14px', padding: '18px 20px', borderRadius: '18px', boxShadow: 'inset 0 0 0 1px var(--hair)' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: '14px', flexWrap: 'wrap' }}>
        <span style={{ fontSize: '13px', color: 'var(--ink-2)' }}>After that</span>
        <span style={{ font: '700 30px/1 var(--serif)', letterSpacing: '-0.03em', color: 'var(--ink)' }}>{release.version}</span>
        {date && <span style={{ fontSize: '13px', color: 'var(--ink-2)' }}>{longDate(date)}{left ? `, ${left}` : ''}</span>}
      </div>
      <Sources release={release} trackerUrl={ctx.trackerUrl} trackerRead={ctx.reading.tracker} />
      {issues.length > 0 && <Lanes lanes={byLane(issues)} ctx={ctx} release={release} />}
    </section>
  )
}

function View({ forge }: PanelProps) {
  const { state, error, refresh, reading } = useReleases(forge)
  const r = state?.reading
  const problem = error ?? state?.lastError?.message
  const ctx: Ctx | null = state && r ? { reading: r, sessions: state.sessions, trackerUrl: state.trackerUrl, forge } : null

  if (state && !state.project) {
    return <div style={{ padding: '22px clamp(16px, 3vw, 32px)' }}><EmptyState title="Pick a project" description="Choose the CW project and its Notion release tracker in this module's settings." action={{ label: 'Open settings', onClick: () => forge.openSettings() }} /></div>
  }

  return (
    <div style={{ padding: '22px clamp(16px, 3vw, 32px) 40px', color: 'var(--ink)', display: 'flex', flexDirection: 'column', gap: '14px', maxWidth: '920px' }}>
      <header style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
        {state?.project && <Badge label={state.project} color="var(--blue)" />}
        <span style={{ marginLeft: 'auto', ...meta }}>{reading ? 'Reading Linear and Notion…' : r ? `Read ${ago(r.at)}` : ''}</span>
        <ActionButton size="sm" variant="ghost" label="Read now" loading={reading} onClick={refresh} />
      </header>

      {problem && (
        <div role="alert" style={{ fontSize: '12.5px', color: 'var(--ink-2)', padding: '10px 14px', borderRadius: '12px', background: soft('--orange', 10), boxShadow: `inset 0 0 0 1px ${soft('--orange', 40)}` }}>
          <b style={{ color: 'var(--orange)' }}>The releases could not be read.</b> {problem}
          {r && <span style={meta}> What you see is the last reading that worked.</span>}
        </div>
      )}

      {!r && !problem && <p style={meta}>{reading ? 'The first reading takes about half a minute.' : 'Not read yet.'}</p>}
      {r && r.releases.length === 0 && <EmptyState title="No upcoming release" description={`Linear${r.tracker ? ' and the Notion tracker' : ''} list no release after the last one shipped.`} />}
      {ctx?.reading.releases[0] && <NextRelease release={ctx.reading.releases[0]} ctx={ctx} />}
      {ctx?.reading.releases.slice(1).map(release => <LaterRelease key={release.version} release={release} ctx={ctx} />)}
    </div>
  )
}

export default definePanel({ id: 'main', title: 'Next release', component: View })
