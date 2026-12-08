import { type FunctionComponent } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { ActionButton, Modal, ToggleSwitch, showToast } from '@forge-dev/ui'
import type { CWSession, Detected, EnvConfig, InfraReport, ProjectEnvStatus } from '@forge-dev/core'
import { copyText, errorText, postJson, requestJson } from '../config/api.js'
import { loadInfra } from '../hooks/useInfra.js'
import { pageCard as card, projectHue, soft } from '../config/types.js'
import { VAR_PIECES, formatBytes, previewVar, rowsToVars, sampleDb, varRows, type VarRow } from '../config/infra.js'

interface EnvProject { project: string; config: EnvConfig; template: { template: string; exists: boolean; size: number | null } | null; sizes: Record<string, number> }
interface EnvSession { project: string; sessionDir: string; db: string | null; redisIndex: number | null; created: string; vars: string[] }
interface EnvsAnswer { projects: EnvProject[]; sessions: EnvSession[]; overview?: ProjectEnvStatus[] }

const daysAgo = (iso: string) => { const d = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago` }

const muted = { fontSize: '12px', color: 'var(--ink-3)' }
const label = { fontSize: '11.5px', fontWeight: 500, color: 'var(--ink-3)' }
const input = { height: '32px', padding: '0 10px', borderRadius: 'var(--r-sm)', border: 0, background: 'var(--well)', boxShadow: 'inset 0 0 0 1px var(--hair-2)', color: 'var(--ink)', fontSize: '12.5px' }
const linkBtn = { fontSize: '12px', color: 'var(--blue-2)', background: 'none', border: 0, padding: 0, cursor: 'pointer' }

// One row per variable: its name, what it is built from, and what a sample session would get
const VarsEditor: FunctionComponent<{ rows: VarRow[]; onChange: (rows: VarRow[]) => void; values: Record<string, string | number | null>; sample: string }> = ({ rows, onChange, values, sample }) => {
  const focused = useRef<{ row: number; el: HTMLInputElement } | null>(null)
  const set = (i: number, patch: Partial<VarRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  // a piece goes where the cursor is in the value last focused, or at the end of the last row
  const insert = (key: string) => {
    const token = `{${key}}`
    const f = focused.current
    const i = f ? f.row : rows.length - 1
    if (i < 0) { onChange([{ name: '', value: token }]); return }
    const value = rows[i].value
    const at = f ? (f.el.selectionStart ?? value.length) : value.length
    set(i, { value: value.slice(0, at) + token + value.slice(f ? (f.el.selectionEnd ?? at) : at) })
    requestAnimationFrame(() => { if (f) { f.el.focus(); f.el.setSelectionRange(at + token.length, at + token.length) } })
  }
  return (
    <div class="flex flex-col" style={{ gap: '8px' }}>
      <div class="flex items-center flex-wrap" style={{ gap: '6px' }}>
        <span style={label}>Insert:</span>
        {VAR_PIECES.map(p => (
          <button key={p.key} type="button" title={p.hint} onMouseDown={(e) => e.preventDefault()} onClick={() => insert(p.key)}
            class="mono cursor-pointer" style={{ fontSize: '11.5px', padding: '3px 8px', borderRadius: '6px', border: 0, background: soft('--blue', 14), color: 'var(--blue-2)' }}>
            {`{${p.key}}`}
          </button>
        ))}
      </div>
      {rows.map((r, i) => {
        const preview = previewVar(r.value, values)
        return (
          <div key={i} class="grid" style={{ gridTemplateColumns: 'minmax(120px, 0.6fr) minmax(0, 1.6fr) auto', gap: '4px 8px', alignItems: 'center' }}>
            <input aria-label="Variable name" class="mono" value={r.name} placeholder="NAME" onInput={(e) => set(i, { name: (e.target as HTMLInputElement).value.toUpperCase() })} style={input} />
            <input aria-label={`Value of ${r.name || 'the variable'}`} class="mono" value={r.value} placeholder="postgres://…/{db}"
              onFocus={(e) => { focused.current = { row: i, el: e.target as HTMLInputElement } }}
              onSelect={(e) => { focused.current = { row: i, el: e.target as HTMLInputElement } }}
              onInput={(e) => set(i, { value: (e.target as HTMLInputElement).value })} style={input} />
            <button type="button" aria-label={`Remove ${r.name || 'this variable'}`} title="Remove" onClick={() => onChange(rows.filter((_, j) => j !== i))}
              class="grid place-items-center cursor-pointer" style={{ width: '28px', height: '28px', border: 0, background: 'none', color: 'var(--ink-3)' }}>
              <span class="i-lucide-x" style={{ width: '13px', height: '13px' }} />
            </button>
            <span />
            <span class="mono truncate" title={preview.text} style={{ fontSize: '11.5px', color: preview.missing.length ? 'var(--state-wait)' : 'var(--state-work)' }}>
              {preview.missing.length ? `needs ${preview.missing.map(m => `{${m}}`).join(', ')}, not set up` : `${sample} gets: ${preview.text || '(empty)'}`}
            </span>
            <span />
          </div>
        )
      })}
      <button type="button" style={{ ...linkBtn, alignSelf: 'flex-start' }} onClick={() => onChange([...rows, { name: '', value: '' }])}>+ Add a variable</button>
    </div>
  )
}

// Detect, pick the source database and the variables, save
const SetupForm: FunctionComponent<{ project: string; existing?: EnvConfig; onDone: () => void; onCancel: () => void }> = ({ project, existing, onDone, onCancel }) => {
  const [found, setFound] = useState<Detected | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [source, setSource] = useState(existing?.postgres?.source ?? '')
  const [useRedis, setUseRedis] = useState(existing ? !!existing.redis : true)
  const [rows, setRows] = useState<VarRow[]>(existing ? varRows(existing.vars) : [])
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    postJson<Detected>(`/api/infra/envs/${encodeURIComponent(project)}/detect`, {})
      .then((d) => {
        setFound(d)
        if (!source) setSource(d.postgres?.defaultDb ?? '')
        if (rows.length === 0) setRows(varRows(d.vars))
      })
      .catch(err => setError(errorText(err)))
  }, [project])

  const redis = useRedis ? found?.redis ?? null : null
  const values: Record<string, string | number | null> = {
    db: sampleDb(project),
    'pg.user': found?.postgres?.user ?? null,
    'pg.password': found?.postgres ? 'hidden' : null,
    'pg.port': found?.postgres?.port ?? null,
    'redis.index': redis ? 1 : null,
    'redis.port': redis?.port ?? null,
  }
  const parsed = rowsToVars(rows)

  const save = async () => {
    if (!found?.postgres || parsed.error) return
    setSaving(true)
    try {
      await requestJson('PUT', `/api/infra/envs/${encodeURIComponent(project)}`, {
        enabled: existing?.enabled ?? true,
        postgres: { container: found.postgres.container, user: found.postgres.user, port: found.postgres.port, source },
        ...(redis ? { redis } : {}),
        vars: parsed.vars,
      })
      showToast(`${project}: session environments saved`, 'success')
      onDone()
    } catch (err) { showToast(errorText(err), 'error') }
    setSaving(false)
  }

  return (
    <div class="flex flex-col" style={{ gap: '14px', padding: '14px 16px', borderRadius: 'var(--r-md)', background: 'var(--well)', boxShadow: 'inset 0 0 0 1px var(--hair)' }}>
      {!found && !error && <span style={muted}>Looking for {project}'s Postgres and Redis…</span>}
      {error && <span style={{ fontSize: '12.5px', color: 'var(--state-err)' }}>{error}</span>}
      {found && !found.postgres && <span style={{ fontSize: '12.5px', color: 'var(--ink-2)' }}>No running Postgres in {project}'s stacks. Start it (for example <code>docker compose up -d postgres redis</code>) and try again.</span>}
      {found?.postgres && (
        <>
          <div class="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '10px 14px' }}>
            <div class="flex flex-col" style={{ gap: '4px' }}>
              <span style={label}>Postgres</span>
              <span class="mono" style={{ fontSize: '12.5px' }}>{found.postgres.container} · {found.postgres.user} · port {found.postgres.port}</span>
            </div>
            <label class="flex flex-col" style={{ gap: '4px' }}>
              <span style={label}>Copy which database for sessions</span>
              <select value={source} onChange={(e) => setSource((e.target as HTMLSelectElement).value)} style={input}>
                {found.postgres.databases.map(d => <option key={d} value={d}>{d}</option>)}
              </select>
            </label>
            <div class="flex flex-col" style={{ gap: '4px' }}>
              <span style={label}>Redis</span>
              {found.redis
                ? <label class="flex items-center" style={{ gap: '8px', fontSize: '12.5px' }}><input type="checkbox" checked={useRedis} onChange={() => setUseRedis(!useRedis)} /> <span class="mono">{found.redis.container} · port {found.redis.port}</span>, an index per session</label>
                : <span style={muted}>none running</span>}
            </div>
          </div>
          <div class="flex flex-col" style={{ gap: '6px' }}>
            <span style={{ ...label, fontSize: '12px' }}>Variables each session's terminal gets. The app and the agent read them, so each session uses its own database.</span>
            <VarsEditor rows={rows} onChange={setRows} values={values} sample="Sample session ABC-123" />
          </div>
          {parsed.error && <span style={{ fontSize: '12px', color: 'var(--state-err)' }}>{parsed.error}</span>}
          <div class="flex items-center justify-end" style={{ gap: '8px' }}>
            <ActionButton size="sm" label="Cancel" variant="secondary" onClick={onCancel} />
            <ActionButton size="sm" label="Save" variant="primary" loading={saving} disabled={!source || !!parsed.error} onClick={save} />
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
  void report
  const overview = data.overview ?? []
  const ready = overview.filter(o => o.state === 'ready')
  const stopped = overview.filter(o => o.state === 'stopped')
  const compose = overview.filter(o => o.state === 'compose')
  const none = overview.filter(o => o.state === 'none')

  // detect, copy and switch on in one go
  const turnOn = async (project: string) => {
    setBusy(project)
    try {
      const r = await postJson<{ config: EnvConfig; copy: { size: number } | null; error?: string; files: string[] }>(`/api/infra/envs/${encodeURIComponent(project)}/turn-on`, {})
      const from = r.files.length ? `variables from ${r.files[0]}` : 'standard variables'
      if (r.copy) showToast(`${project} is on · base copy ${formatBytes(r.copy.size)} · ${from}`, 'success')
      else showToast(`${project} is set up but off: ${r.error ?? 'the base copy could not be made'}`, 'error')
      await load()
    } catch (err) { showToast(errorText(err), 'error') }
    setBusy(null)
  }

  const startPostgres = async (project: string) => {
    setBusy(project)
    try {
      const r = await postJson<{ started: string[] }>(`/api/infra/envs/${encodeURIComponent(project)}/start-postgres`, {})
      showToast(`Started ${r.started.join(', ')}`, 'success')
      await loadInfra(true)
      await new Promise(res => setTimeout(res, 1500))
      await load()
    } catch (err) { showToast(errorText(err), 'error') }
    setBusy(null)
  }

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
      showToast(`Base copy ready · ${formatBytes(r.size)}`, 'success')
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
        <span style={muted}>Each session gets its own database, cloned in seconds from a copy of yours, and its own Redis index. Mark done drops them.</span>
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
              <button type="button" class="cursor-pointer" style={{ fontSize: '12.5px', color: 'var(--blue-2)', background: 'none', border: 0 }} onClick={() => setEditing(p.project)}>Settings</button>
              <ToggleSwitch checked={p.config.enabled} label={`Session environments for ${p.project}`} onChange={(on) => void toggle(p, on)} />
            </div>
            {editing === p.project && <SetupForm project={p.project} existing={p.config} onCancel={() => setEditing(null)} onDone={() => { setEditing(null); void load() }} />}
            {pg && (
              <div class="flex items-center flex-wrap" style={{ gap: '8px 14px', fontSize: '12.5px', color: 'var(--ink-2)' }}>
                <span class="mono">{pg.container}</span>
                <span>base copy of</span>
                <span class="mono" style={{ color: 'var(--ink)' }}>{pg.source}</span>
                {p.template?.exists
                  ? <span class="mono" style={muted} title={p.template.template}>{formatBytes(p.template.size ?? 0)}</span>
                  : <span style={{ fontSize: '12px', color: 'var(--state-wait)' }}>not made yet: sessions cannot get a database</span>}
                {p.template?.exists && p.config.copiedAt && (
                  <span style={muted}>made {daysAgo(p.config.copiedAt)}{(p.config.refreshDays ?? 7) > 0 ? ` · remade every ${p.config.refreshDays ?? 7} days when nothing uses ${pg.source}` : ''}</span>
                )}
                {p.config.redis && <span style={muted}>· Redis <span class="mono">{p.config.redis.container}</span></span>}
                <span class="flex-1" />
                <ActionButton size="sm" label={p.template?.exists ? 'Refresh copy' : 'Make base copy'} variant={p.template?.exists ? 'secondary' : 'primary'} loading={busy === p.project} onClick={() => makeTemplate(p.project)} />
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

      {ready.map(o => (
        <div key={o.project} class="flex flex-col" style={{ ...card, padding: '14px 18px', gap: '10px', background: `linear-gradient(90deg, ${soft('--blue', 8)}, var(--card) 50%)` }}>
          <div class="flex items-center flex-wrap" style={{ gap: '10px' }}>
            <i style={{ width: '4px', height: '20px', borderRadius: '2px', background: projectHue(o.project) }} />
            <span style={{ fontFamily: 'var(--serif)', fontSize: '18px', fontWeight: 600 }}>{o.project}</span>
            <span style={muted}>runs Postgres in <span class="mono">{o.postgres?.container}</span>. Ready to give each session its own database.</span>
            <span class="flex-1" />
            {editing !== o.project && <button type="button" style={linkBtn} onClick={() => setEditing(o.project)}>Set up by hand</button>}
            <ActionButton size="sm" label="Turn on" variant="primary" loading={busy === o.project} onClick={() => turnOn(o.project)} />
          </div>
          {editing === o.project && <SetupForm project={o.project} onCancel={() => setEditing(null)} onDone={() => { setEditing(null); void load() }} />}
        </div>
      ))}

      {stopped.map(o => (
        <div key={o.project} class="flex items-center flex-wrap" style={{ ...card, padding: '12px 18px', gap: '10px' }}>
          <i style={{ width: '4px', height: '20px', borderRadius: '2px', background: projectHue(o.project) }} />
          <span style={{ fontFamily: 'var(--serif)', fontSize: '17px', fontWeight: 600 }}>{o.project}</span>
          <span style={muted}>its Postgres <span class="mono">{o.postgres?.container}</span> is stopped. Start it to turn this on.</span>
          <span class="flex-1" />
          <ActionButton size="sm" label="Start Postgres" variant="secondary" loading={busy === o.project} onClick={() => startPostgres(o.project)} />
        </div>
      ))}

      {compose.map(o => {
        const cmd = `docker compose -f ${o.compose!.file} up -d${o.compose!.service ? ` ${o.compose!.service}` : ''}`
        return (
          <div key={o.project} class="flex items-center flex-wrap" style={{ ...card, padding: '12px 18px', gap: '10px' }}>
            <i style={{ width: '4px', height: '20px', borderRadius: '2px', background: projectHue(o.project) }} />
            <span style={{ fontFamily: 'var(--serif)', fontSize: '17px', fontWeight: 600 }}>{o.project}</span>
            <span style={muted}>its compose file has a Postgres nothing has started. In the project's folder run</span>
            <code class="mono" style={{ fontSize: '12px', padding: '3px 8px', borderRadius: '6px', background: 'var(--well)', boxShadow: 'inset 0 0 0 1px var(--hair)' }}>{cmd}</code>
            <button type="button" style={linkBtn} onClick={() => copyText(cmd, 'Command')}>Copy</button>
          </div>
        )
      })}

      {none.length > 0 && (
        <p style={{ ...muted, lineHeight: 1.6 }}>
          No Postgres in Docker, so nothing to copy: {none.map(o => o.project).join(', ')}. A project gets its turn once its Postgres runs in Docker.
        </p>
      )}

      {data.projects.length === 0 && overview.length === 0 && (
        <p style={muted}>No CW project yet.</p>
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
