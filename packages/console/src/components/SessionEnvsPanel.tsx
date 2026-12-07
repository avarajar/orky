import { type FunctionComponent } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { ActionButton, Modal, ToggleSwitch, showToast } from '@forge-dev/ui'
import type { CWSession, Detected, EnvConfig, InfraReport } from '@forge-dev/core'
import { errorText, postJson, requestJson } from '../config/api.js'
import { pageCard as card, projectHue, soft } from '../config/types.js'
import { formatBytes } from '../config/infra.js'

interface EnvProject { project: string; config: EnvConfig; template: { template: string; exists: boolean; size: number | null } | null; sizes: Record<string, number> }
interface EnvSession { project: string; sessionDir: string; db: string | null; redisIndex: number | null; created: string; vars: string[] }
interface EnvsAnswer { projects: EnvProject[]; sessions: EnvSession[] }

const muted = { fontSize: '12px', color: 'var(--ink-3)' }
const label = { fontSize: '11.5px', fontWeight: 500, color: 'var(--ink-3)' }
const input = { height: '32px', padding: '0 10px', borderRadius: 'var(--r-sm)', border: 0, background: 'var(--well)', boxShadow: 'inset 0 0 0 1px var(--hair-2)', color: 'var(--ink)', fontSize: '12.5px' }

const varsText = (vars: Record<string, string>) => Object.entries(vars).map(([k, v]) => `${k}=${v}`).join('\n')
function parseVars(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of text.split('\n')) { const i = line.indexOf('='); if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim() }
  return out
}

// Detect, pick the source database and the variables, save
const SetupForm: FunctionComponent<{ project: string; existing?: EnvConfig; onDone: () => void; onCancel: () => void }> = ({ project, existing, onDone, onCancel }) => {
  const [found, setFound] = useState<Detected | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [source, setSource] = useState(existing?.postgres?.source ?? '')
  const [useRedis, setUseRedis] = useState(existing ? !!existing.redis : true)
  const [vars, setVars] = useState(existing ? varsText(existing.vars) : '')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    postJson<Detected>(`/api/infra/envs/${encodeURIComponent(project)}/detect`, {})
      .then((d) => {
        setFound(d)
        if (!source) setSource(d.postgres?.defaultDb ?? '')
        if (!vars) setVars(varsText(d.vars))
      })
      .catch(err => setError(errorText(err)))
  }, [project])

  const save = async () => {
    if (!found?.postgres) return
    setSaving(true)
    try {
      await requestJson('PUT', `/api/infra/envs/${encodeURIComponent(project)}`, {
        enabled: existing?.enabled ?? true,
        postgres: { container: found.postgres.container, user: found.postgres.user, port: found.postgres.port, source },
        ...(useRedis && found.redis ? { redis: found.redis } : {}),
        vars: parseVars(vars),
      })
      showToast(`${project}: session environments saved`, 'success')
      onDone()
    } catch (err) { showToast(errorText(err), 'error') }
    setSaving(false)
  }

  return (
    <div class="flex flex-col" style={{ gap: '12px', padding: '14px 16px', borderRadius: 'var(--r-md)', background: 'var(--well)', boxShadow: 'inset 0 0 0 1px var(--hair)' }}>
      {!found && !error && <span style={muted}>Looking for {project}'s Postgres and Redis…</span>}
      {error && <span style={{ fontSize: '12.5px', color: 'var(--state-err)' }}>{error}</span>}
      {found && !found.postgres && <span style={{ fontSize: '12.5px', color: 'var(--ink-2)' }}>No running Postgres in {project}'s stacks. Start it (for example <code>docker compose up -d postgres redis</code>) and try again.</span>}
      {found?.postgres && (
        <>
          <div class="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '10px 14px' }}>
            <label class="flex flex-col" style={{ gap: '4px' }}>
              <span style={label}>Postgres</span>
              <span class="mono" style={{ fontSize: '12.5px' }}>{found.postgres.container} · {found.postgres.user} · port {found.postgres.port}</span>
            </label>
            <label class="flex flex-col" style={{ gap: '4px' }}>
              <span style={label}>Clone sessions from</span>
              <select value={source} onChange={(e) => setSource((e.target as HTMLSelectElement).value)} style={input}>
                {found.postgres.databases.map(d => <option key={d} value={d}>{d}</option>)}
              </select>
            </label>
            <label class="flex flex-col" style={{ gap: '4px' }}>
              <span style={label}>Redis</span>
              {found.redis
                ? <span class="flex items-center" style={{ gap: '8px', fontSize: '12.5px' }}><input type="checkbox" checked={useRedis} onChange={() => setUseRedis(!useRedis)} /> <span class="mono">{found.redis.container} · port {found.redis.port}</span>, an index per session</span>
                : <span style={muted}>none running</span>}
            </label>
          </div>
          <label class="flex flex-col" style={{ gap: '4px' }}>
            <span style={label}>Variables each session's terminal gets · {'{pg.user} {pg.password} {pg.port} {db} {redis.port} {redis.index}'}</span>
            <textarea class="mono" rows={3} value={vars} onInput={(e) => setVars((e.target as HTMLTextAreaElement).value)} style={{ ...input, height: 'auto', padding: '8px 10px', resize: 'vertical' }} />
          </label>
          <div class="flex items-center justify-end" style={{ gap: '8px' }}>
            <ActionButton size="sm" label="Cancel" variant="secondary" onClick={onCancel} />
            <ActionButton size="sm" label="Save" variant="primary" loading={saving} disabled={!source} onClick={save} />
          </div>
        </>
      )}
      {(!found?.postgres) && <div class="flex justify-end"><ActionButton size="sm" label="Close" variant="secondary" onClick={onCancel} /></div>}
    </div>
  )
}

export const SessionEnvsPanel: FunctionComponent<{ report: InfraReport; sessions: CWSession[]; onOpenSession: (project: string, sessionDir: string) => void }> = ({ report, sessions, onOpenSession }) => {
  const [data, setData] = useState<EnvsAnswer | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [removing, setRemoving] = useState<EnvSession | null>(null)

  const load = () => requestJson<EnvsAnswer>('GET', '/api/infra/envs').then(setData).catch(() => setData({ projects: [], sessions: [] }))
  useEffect(() => { void load() }, [])

  if (!data) return null
  const configured = new Set(data.projects.map(p => p.project))
  // projects running a Postgres that have no setup yet
  const candidates = [...new Set(report.stacks
    .filter(s => s.project && !configured.has(s.project) && s.containers.some(c => c.state === 'running' && /postgres/i.test(c.image)))
    .map(s => s.project!))]

  const status = (e: EnvSession) => {
    const s = sessions.find(x => x.project === e.project && x.sessionDir === e.sessionDir)
    return !s ? 'gone' : s.status
  }

  const toggle = async (p: EnvProject, on: boolean) => {
    try {
      await requestJson('PUT', `/api/infra/envs/${encodeURIComponent(p.project)}`, { ...p.config, enabled: on })
      await load()
    } catch (err) { showToast(errorText(err), 'error') }
  }

  const makeTemplate = async (project: string) => {
    setBusy(project)
    try {
      const r = await postJson<{ template: string; size: number }>(`/api/infra/envs/${encodeURIComponent(project)}/template`, {})
      showToast(`${r.template} ready · ${formatBytes(r.size)}`, 'success')
      await load()
    } catch (err) { showToast(errorText(err), 'error') }
    setBusy(null)
  }

  const remove = async () => {
    if (!removing) return
    try {
      const r = await requestJson<{ dropped: string[] }>('DELETE', `/api/infra/envs/${encodeURIComponent(removing.project)}/sessions/${encodeURIComponent(removing.sessionDir)}`, { confirm: true })
      showToast(`Dropped ${r.dropped.join(', ') || 'nothing'}`, 'success')
      setRemoving(null)
      await load()
    } catch (err) { showToast(errorText(err), 'error') }
  }

  return (
    <section class="flex flex-col" style={{ gap: '12px' }}>
      <div class="flex items-baseline flex-wrap" style={{ gap: '12px' }}>
        <h2 style={{ fontFamily: 'var(--serif)', fontSize: '21px', fontWeight: 600, letterSpacing: '-0.02em' }}>Session environments</h2>
        <span style={muted}>Each session gets its own database, cloned in seconds from a template, and its own Redis index. Mark done drops them.</span>
      </div>

      {data.projects.map(p => {
        const envs = data.sessions.filter(e => e.project === p.project)
        const pg = p.config.postgres
        return (
          <div key={p.project} class="flex flex-col" style={{ ...card, padding: '14px 18px', gap: '12px' }}>
            <div class="flex items-center flex-wrap" style={{ gap: '10px' }}>
              <i style={{ width: '4px', height: '20px', borderRadius: '2px', background: projectHue(p.project) }} />
              <span style={{ fontFamily: 'var(--serif)', fontSize: '18px', fontWeight: 600 }}>{p.project}</span>
              <span style={muted}>{p.config.enabled ? 'new task and review sessions get their own environment' : 'off: sessions use the shared database'}</span>
              <span class="flex-1" />
              <button type="button" class="cursor-pointer" style={{ fontSize: '12.5px', color: 'var(--blue-2)', background: 'none', border: 0 }} onClick={() => setEditing(p.project)}>Edit</button>
              <ToggleSwitch checked={p.config.enabled} label={`Session environments for ${p.project}`} onChange={(on) => void toggle(p, on)} />
            </div>
            {editing === p.project && <SetupForm project={p.project} existing={p.config} onCancel={() => setEditing(null)} onDone={() => { setEditing(null); void load() }} />}
            {pg && (
              <div class="flex items-center flex-wrap" style={{ gap: '8px 14px', fontSize: '12.5px', color: 'var(--ink-2)' }}>
                <span class="mono">{pg.container}</span>
                <span>clones</span>
                <span class="mono" style={{ color: 'var(--ink)' }}>{pg.source}</span>
                <span>→</span>
                <span class="mono" style={{ color: 'var(--ink)' }}>{p.template?.template}</span>
                {p.template?.exists
                  ? <span class="mono" style={muted}>{formatBytes(p.template.size ?? 0)}</span>
                  : <span style={{ fontSize: '12px', color: 'var(--state-wait)' }}>not made yet: sessions cannot get a database</span>}
                {p.config.redis && <span style={muted}>· Redis <span class="mono">{p.config.redis.container}</span></span>}
                <span class="flex-1" />
                <ActionButton size="sm" label={p.template?.exists ? 'Refresh template' : 'Create template'} variant={p.template?.exists ? 'secondary' : 'primary'} loading={busy === p.project} onClick={() => makeTemplate(p.project)} />
              </div>
            )}
            <div class="flex flex-wrap" style={{ gap: '5px' }}>
              {Object.keys(p.config.vars).map(v => <span key={v} class="mono" style={{ fontSize: '11.5px', padding: '2px 7px', borderRadius: '6px', background: 'var(--well)', boxShadow: 'inset 0 0 0 1px var(--hair)', color: 'var(--ink-2)' }}>{v}</span>)}
            </div>
            {envs.length > 0 && (
              <div class="flex flex-col" style={{ borderTop: '1px solid var(--hair)' }}>
                {envs.map(e => {
                  const st = status(e)
                  const size = (e.db ? (p.sizes[e.db] ?? 0) + (p.sizes[`test_${e.db}`] ?? 0) : 0)
                  return (
                    <div key={e.sessionDir} class="grid items-center" style={{ gridTemplateColumns: 'minmax(0, 1.2fr) minmax(0, 1fr) 80px 70px 90px auto', gap: '12px', padding: '8px 0', borderBottom: '1px solid var(--hair-soft)', fontSize: '12.5px' }}>
                      {st === 'gone'
                        ? <span class="mono truncate" style={{ color: 'var(--ink-2)' }}>{e.sessionDir}</span>
                        : <button type="button" class="mono truncate text-left cursor-pointer" style={{ color: 'var(--blue-2)', background: 'none', border: 0, padding: 0, fontSize: '12.5px' }} onClick={() => onOpenSession(e.project, e.sessionDir)}>{e.sessionDir}</button>}
                      <span class="mono truncate" style={{ color: 'var(--ink)' }}>{e.db ?? '—'}</span>
                      <span class="mono" style={muted}>{formatBytes(size)}</span>
                      <span class="mono" style={muted}>{e.redisIndex !== null ? `redis ${e.redisIndex}` : ''}</span>
                      <span style={{ fontSize: '11.5px', fontWeight: 600, color: st === 'active' ? 'var(--state-work)' : 'var(--state-err)' }}>{st === 'active' ? 'open' : st === 'done' ? 'done' : 'session gone'}</span>
                      <button type="button" class="cursor-pointer" style={{ fontSize: '12px', color: st === 'active' ? 'var(--ink-3)' : 'var(--state-err)', background: 'none', border: 0 }} onClick={() => setRemoving(e)}>Drop…</button>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )
      })}

      {candidates.map(project => (
        <div key={project} class="flex flex-col" style={{ ...card, padding: '14px 18px', gap: '10px', background: `linear-gradient(90deg, ${soft('--blue', 8)}, var(--card) 50%)` }}>
          <div class="flex items-center" style={{ gap: '10px' }}>
            <i style={{ width: '4px', height: '20px', borderRadius: '2px', background: projectHue(project) }} />
            <span style={{ fontFamily: 'var(--serif)', fontSize: '18px', fontWeight: 600 }}>{project}</span>
            <span style={muted}>runs a Postgres. Give each of its sessions its own database?</span>
            <span class="flex-1" />
            {editing !== project && <ActionButton size="sm" label="Set up" variant="primary" onClick={() => setEditing(project)} />}
          </div>
          {editing === project && <SetupForm project={project} onCancel={() => setEditing(null)} onDone={() => { setEditing(null); void load() }} />}
        </div>
      ))}

      {data.projects.length === 0 && candidates.length === 0 && (
        <p style={muted}>No project runs a Postgres right now. Start one, and it shows up here to set up.</p>
      )}

      <Modal
        open={!!removing}
        title={`Drop ${removing?.db ?? removing?.sessionDir ?? ''}`}
        onClose={() => setRemoving(null)}
        footer={(
          <div class="flex items-center justify-end" style={{ gap: '8px' }}>
            <ActionButton label="Cancel" variant="secondary" onClick={() => setRemoving(null)} />
            <ActionButton label="Drop" variant="destructive" onClick={remove} />
          </div>
        )}
      >
        {removing && (
          <p style={{ fontSize: '13px', color: 'var(--ink-2)' }}>
            Drops <span class="mono">{removing.db}</span> and <span class="mono">test_{removing.db}</span>{removing.redisIndex !== null && <>, and flushes Redis index {removing.redisIndex}</>}. {status(removing) === 'active' ? 'The session is still open: its terminal keeps pointing at a database that no longer exists until it is set up again.' : 'Its session is no longer open.'} This cannot be undone.
          </p>
        )}
      </Modal>
    </section>
  )
}
