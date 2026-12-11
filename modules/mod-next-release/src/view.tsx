import { useCallback, useEffect, useState } from 'preact/hooks'
import { definePanel, type PanelClient, type PanelProps } from '@forge-dev/sdk'
import { ActionButton, Badge, EmptyState, showToast } from '@forge-dev/ui'
import type { Issue, ReleaseReading, State } from './reader'
import type { Started } from './server'
import { ago, countdown, isClosed, sortByState, summary, toneOf } from './labels'

const muted = { fontSize: '11.5px', color: 'var(--ink-3)' }
const linkStyle = { fontSize: '12px', fontWeight: 600, color: 'var(--blue)', textDecoration: 'none', whiteSpace: 'nowrap' as const }
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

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

  // state changes only through this page's actions or a reading in progress, so only the latter is polled
  const inFlight = state?.inFlight === true
  useEffect(() => {
    if (!inFlight) return
    const id = setInterval(load, 3000)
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

  return { state, setState, error, refresh, reading: refreshing || inFlight }
}

const chip = (label: string, tone: string) => <Badge label={label} color={`var(${tone})`} />

function Bar({ issues }: { issues: Issue[] }) {
  return (
    <div style={{ display: 'flex', gap: '3px', height: '8px' }} aria-hidden="true">
      {issues.map(i => <i key={i.id} title={`${i.id} · ${i.status}`} style={{ flex: 1, borderRadius: '3px', background: `var(${toneOf(i)})` }} />)}
    </div>
  )
}

function IssueRow({ issue, started, onStart, busy }: { issue: Issue; started: boolean; onStart: () => void; busy: boolean }) {
  const closed = isClosed(issue)
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr auto', alignItems: 'center', gap: '10px', padding: '8px 10px', borderRadius: '10px', background: 'var(--card)', border: '1px solid var(--hair)', opacity: closed ? 0.7 : 1 }}>
      {chip(issue.status, toneOf(issue))}
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: '13px', color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textDecoration: issue.statusType === 'canceled' ? 'line-through' : 'none' }}>
          <span style={{ fontFamily: 'var(--mono)', fontSize: '11.5px', color: 'var(--ink-3)', marginRight: '8px' }}>{issue.id}</span>{issue.title}
        </div>
        <div style={muted}>{[issue.project, issue.priority && issue.priority !== 'No priority' ? issue.priority : undefined, issue.updatedAt && `updated ${ago(issue.updatedAt)}`].filter(Boolean).join(' · ')}</div>
      </div>
      <span style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
        {issue.url && <a href={issue.url} target="_blank" rel="noreferrer" style={linkStyle}>Linear ↗</a>}
        {!closed && <ActionButton size="sm" variant="secondary" label={started ? 'Open' : 'Start'} loading={busy} onClick={onStart} />}
      </span>
    </div>
  )
}

function ReleaseCard({ release, next, started, start, busy }: { release: ReleaseReading; next: boolean; started: string[]; start: (id: string) => void; busy: string | null }) {
  const date = release.due ? new Date(`${release.due}T00:00:00`) : null
  const left = date && countdown(date)
  const issues = sortByState(release.issues ?? [])
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: '12px', padding: next ? '18px' : '14px 18px', borderRadius: '16px', background: next ? 'var(--card-2, var(--card))' : 'transparent', border: `1px solid ${next ? 'var(--hair-2)' : 'var(--hair)'}`, boxShadow: next ? 'var(--shadow-card)' : 'none' }}>
      <header style={{ display: 'flex', alignItems: 'baseline', gap: '12px', flexWrap: 'wrap' }}>
        <span style={{ ...muted, textTransform: 'uppercase', letterSpacing: '.06em', fontWeight: 600 }}>{next ? 'Next release' : 'After that'}</span>
        <span style={{ fontFamily: 'var(--serif)', fontSize: next ? '34px' : '22px', fontWeight: 700, color: 'var(--ink)', lineHeight: 1 }}>{release.version}</span>
        {release.linear?.stage && chip(release.linear.stage, release.linear.stageType === 'started' ? '--blue' : '--ink-3')}
        {release.target && <span style={{ fontSize: '13px', color: 'var(--ink-2)' }}>target {date ? date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : release.target}{left ? ` · ${left}` : ''}</span>}
        {release.linear?.url && <a href={release.linear.url} target="_blank" rel="noreferrer" style={{ ...linkStyle, marginLeft: 'auto' }}>Release in Linear ↗</a>}
      </header>
      {release.issues === null
        ? <div style={muted}>{release.linear ? 'Your issues could not be read.' : 'Not in Linear yet: only the Notion tracker lists it.'}</div>
        : (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <span style={{ fontSize: '13px', color: 'var(--ink)', fontWeight: 600 }}>{summary(issues)}</span>
              {release.linear?.issueCount !== undefined && <span style={muted}>of {release.linear.issueCount} in the release</span>}
            </div>
            {issues.length > 0 && <Bar issues={issues} />}
            {issues.map(i => <IssueRow key={i.id} issue={i} started={started.includes(i.id)} busy={busy === i.id} onStart={() => start(i.id)} />)}
          </>
        )}
    </section>
  )
}

function View({ forge }: PanelProps) {
  const { state, setState, error, refresh, reading } = useReleases(forge)
  const [busy, setBusy] = useState<string | null>(null)
  const r = state?.reading
  const problem = error ?? state?.lastError?.message

  const start = async (id: string) => {
    setBusy(id)
    try {
      const res = await forge.action<{ session: Started }>('start', { id })
      if (!res) return
      forge.openSession(res.session.project, res.session.sessionDir)
      setState(s => (s && !s.started.includes(id) ? { ...s, started: [...s.started, id] } : s))
    } catch (e) {
      showToast(`Could not start ${id}: ${message(e)}`, 'error')
    } finally {
      setBusy(null)
    }
  }

  if (state && !state.project) {
    return <div style={{ padding: '22px clamp(16px, 3vw, 32px)' }}><EmptyState title="Pick a project" description="Choose the CW project and its Notion release tracker in this module's settings." action={{ label: 'Settings', onClick: () => forge.openSettings() }} /></div>
  }

  return (
    <div style={{ padding: '22px clamp(16px, 3vw, 32px)', color: 'var(--ink)', display: 'flex', flexDirection: 'column', gap: '18px', maxWidth: '980px' }}>
      <header style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
        {state?.project && chip(state.project, '--blue')}
        <span style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={muted}>{reading ? 'reading Linear and Notion…' : r ? `read ${ago(r.at)}` : ''}</span>
          <ActionButton size="sm" variant="secondary" label="Read now" loading={reading} onClick={refresh} />
        </span>
      </header>

      {problem && (
        <div role="alert" style={{ fontSize: '12.5px', color: 'var(--ink-2)', padding: '10px 12px', borderRadius: '10px', border: '1px solid color-mix(in srgb, var(--orange) 40%, transparent)' }}>
          <b style={{ color: 'var(--orange)' }}>Could not read the releases.</b> {problem}
          {r && <span style={muted}> Below is the last good reading.</span>}
        </div>
      )}

      {!r && !problem && <div style={muted}>{reading ? 'The first reading takes a minute or two.' : 'Not read yet.'}</div>}
      {r && r.releases.length === 0 && <EmptyState title="No upcoming release" description={`Nothing found in Linear${r.tracker ? ' or the Notion tracker' : ''}.`} />}
      {r?.releases.map((release, i) => <ReleaseCard key={release.version} release={release} next={i === 0} started={state?.started ?? []} start={start} busy={busy} />)}
    </div>
  )
}

export default definePanel({ id: 'main', title: 'Next release', component: View })
