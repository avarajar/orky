import { type FunctionComponent } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { ActionButton, Modal, ToggleSwitch, showToast } from '@forge-dev/ui'
import type { CWSession, Detected, EnvConfig, InfraReport, ProjectEnvStatus } from '@forge-dev/core'
import { errorText, postJson, requestJson } from '../config/api.js'
import { loadInfra } from '../hooks/useInfra.js'
import { pageCard as card, projectHue, soft } from '../config/types.js'
import { CUSTOM_HINT, VAR_KINDS, VAR_PIECES, baseCopyState, isPerSession, formatBytes, kindOf, previewVar, rowsToVars, sampleDb, varRows, type VarRow } from '../config/infra.js'

interface EnvProject { project: string; config: EnvConfig; template: { template: string; exists: boolean | null; size: number | null } | null; sizes: Record<string, number> }
interface EnvSession { project: string; sessionDir: string; db: string | null; redisIndex: number | null; created: string; vars: string[] }
interface EnvsAnswer { projects: EnvProject[]; sessions: EnvSession[]; overview?: ProjectEnvStatus[] }

const AVAILABLE_NOTE: Record<'ready' | 'stopped' | 'compose', (o: ProjectEnvStatus) => string> = {
  ready: o => `Postgres runs in ${o.postgres?.container}. Turn on copies its database and gives each session its own.`,
  stopped: o => `Postgres ${o.postgres?.container} is stopped. Turn on starts it, then sets everything up.`,
  compose: o => `Postgres is in ${o.compose?.file} but never started. Turn on starts it (with an empty database), then sets everything up.`,
}

const muted = { fontSize: '12px', color: 'var(--ink-3)' }
const label = { fontSize: '11.5px', fontWeight: 500, color: 'var(--ink-3)' }
const input = { height: '32px', padding: '0 10px', borderRadius: 'var(--r-sm)', border: 0, background: 'var(--well)', boxShadow: 'inset 0 0 0 1px var(--hair-2)', color: 'var(--ink)', fontSize: '12.5px' }
const linkBtn = { fontSize: '12px', color: 'var(--blue-2)', background: 'none', border: 0, padding: 0, cursor: 'pointer' }

// One row per variable: the name the app reads, what it holds (chosen in words), what that choice is for, and what a sample session would get.
// Only Custom shows a value to write, with buttons that insert the pieces at the cursor.
const KIND_GROUPS: Array<{ group: 'session' | 'fixed'; label: string }> = [
  { group: 'session', label: 'Different in every session: pick one of these' },
  { group: 'fixed', label: 'Same in every session: only if your app reads the connection in pieces' },
]
const example = { fontSize: '11.5px', lineHeight: 1.7, padding: '8px 12px', borderRadius: 'var(--r-sm)', background: 'var(--card)', boxShadow: 'inset 0 0 0 1px var(--hair)' }
const VarsEditor: FunctionComponent<{ rows: VarRow[]; onChange: (rows: VarRow[]) => void; values: Record<string, string | number | null>; sample: string }> = ({ rows, onChange, values, sample }) => {
  const [custom, setCustom] = useState<Set<number>>(() => new Set(rows.map((r, i) => (kindOf(r.value) === 'custom' ? i : -1)).filter(i => i >= 0)))
  const fields = useRef<Record<number, HTMLInputElement | null>>({})
  const set = (i: number, patch: Partial<VarRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const choose = (i: number, kind: string) => {
    const next = new Set(custom)
    if (kind === 'custom') { next.add(i); setCustom(next); return }
    next.delete(i); setCustom(next)
    set(i, { value: VAR_KINDS.find(k => k.id === kind)!.template })
  }
  const insert = (i: number, key: string) => {
    const token = `{${key}}`
    const el = fields.current[i]
    const value = rows[i].value
    const at = el?.selectionStart ?? value.length
    const to = el?.selectionEnd ?? at
    set(i, { value: value.slice(0, at) + token + value.slice(to) })
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(at + token.length, at + token.length) })
  }
  const remove = (i: number) => {
    onChange(rows.filter((_, j) => j !== i))
    setCustom(new Set([...custom].filter(j => j !== i).map(j => (j > i ? j - 1 : j))))
  }
  const shared = rows.length > 0 && !rows.some(r => isPerSession(r.value))
  return (
    <div class="flex flex-col" style={{ gap: '10px' }}>
      {rows.length > 0 && (
        <div class="grid" style={{ gridTemplateColumns: 'minmax(140px, 0.8fr) minmax(0, 1.2fr) 28px', gap: '8px' }}>
          <span style={label}>Variable your app reads</span>
          <span style={label}>What Orky puts in it, for each session</span>
        </div>
      )}
      {rows.map((r, i) => {
        const kind = custom.has(i) ? 'custom' : kindOf(r.value)
        const preview = previewVar(r.value, values)
        const hint = kind === 'custom' ? CUSTOM_HINT : VAR_KINDS.find(k => k.id === kind)?.hint
        return (
          <div key={i} class="flex flex-col" style={{ gap: '5px' }}>
            <div class="grid" style={{ gridTemplateColumns: 'minmax(140px, 0.8fr) minmax(0, 1.2fr) auto', gap: '8px', alignItems: 'center' }}>
              <input aria-label="Variable name" class="mono" value={r.name} placeholder="NAME" onInput={(e) => set(i, { name: (e.target as HTMLInputElement).value.toUpperCase() })} style={input} />
              <select aria-label={`What ${r.name || 'the variable'} holds`} value={kind} onChange={(e) => choose(i, (e.target as HTMLSelectElement).value)} style={input}>
                {KIND_GROUPS.map(g => (
                  <optgroup key={g.group} label={g.label}>
                    {VAR_KINDS.filter(k => k.group === g.group).map(k => <option key={k.id} value={k.id}>{k.label}</option>)}
                  </optgroup>
                ))}
                <optgroup label="Something else">
                  <option value="custom">Custom… (write it with pieces)</option>
                </optgroup>
              </select>
              <button type="button" aria-label={`Remove ${r.name || 'this variable'}`} title="Remove" onClick={() => remove(i)}
                class="grid place-items-center cursor-pointer" style={{ width: '28px', height: '28px', border: 0, background: 'none', color: 'var(--ink-3)' }}>
                <span class="i-lucide-x" style={{ width: '13px', height: '13px' }} />
              </button>
            </div>
            {hint && <span style={{ fontSize: '11.5px', color: 'var(--ink-3)', paddingLeft: '2px' }}>{hint}</span>}
            {kind === 'custom' && (
              <div class="flex flex-col" style={{ gap: '5px', paddingLeft: '2px' }}>
                <input ref={(el) => { fields.current[i] = el }} aria-label={`Value of ${r.name || 'the variable'}`} class="mono" value={r.value} placeholder="postgres://…/{db}"
                  onInput={(e) => set(i, { value: (e.target as HTMLInputElement).value })} style={input} />
                <div class="flex items-center flex-wrap" style={{ gap: '5px' }}>
                  <span style={label}>Insert:</span>
                  {VAR_PIECES.map(p => (
                    <button key={p.key} type="button" title={p.hint} onMouseDown={(e) => e.preventDefault()} onClick={() => insert(i, p.key)}
                      class="mono cursor-pointer" style={{ fontSize: '11px', padding: '2px 7px', borderRadius: '6px', border: 0, background: soft('--blue', 14), color: 'var(--blue-2)' }}>
                      {`{${p.key}}`}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <span class="mono truncate" title={preview.text} style={{ fontSize: '11.5px', paddingLeft: '2px', color: preview.missing.length ? 'var(--state-wait)' : 'var(--state-work)' }}>
              {preview.missing.length ? `needs ${preview.missing.map(m => `{${m}}`).join(', ')}, not set up` : `${sample} gets ${r.name || 'it'}=${preview.text || '(empty)'}`}
            </span>
          </div>
        )
      })}
      {shared && <span style={{ fontSize: '12px', color: 'var(--state-wait)' }}>None of these differs per session, so sessions would still use your database and Redis. Pick a "Session's…" option for the variable that says which database or Redis to use.</span>}
      <button type="button" style={{ ...linkBtn, alignSelf: 'flex-start' }} onClick={() => onChange([...rows, { name: '', value: VAR_KINDS.find(k => k.id === 'db-name')!.template }])}>+ Add a variable</button>
      <details style={{ fontSize: '12px', color: 'var(--ink-2)' }}>
        <summary class="cursor-pointer" style={{ color: 'var(--blue-2)' }}>Examples: which rows does my app need?</summary>
        <div class="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '10px', marginTop: '8px' }}>
          <div class="flex flex-col" style={{ gap: '6px' }}>
            <span>An app that reads one URL (most Django, Rails, Node apps):</span>
            <div class="mono" style={example}>DATABASE_URL → Session's database URL<br />REDIS_URL → Session's Redis URL</div>
          </div>
          <div class="flex flex-col" style={{ gap: '6px' }}>
            <span>An app that reads pieces (common in Laravel): only the name must change, the rest can stay in .env.</span>
            <div class="mono" style={example}>DB_DATABASE → Session's database name<br />REDIS_DB → Session's Redis index</div>
          </div>
        </div>
        <span style={{ display: 'block', marginTop: '8px', color: 'var(--ink-3)' }}>Use the exact name your code reads: check its settings file. Some frameworks add a prefix, such as DJANGO_ in DJANGO_REDIS_URL.</span>
      </details>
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

  // a stopped Postgres is not detected; a configured project then shows its saved setup, and Orky starts it when needed
  const saved = !found?.postgres && existing?.postgres ? existing.postgres : null
  const pg = found?.postgres ?? (saved ? { ...saved, databases: [saved.source], defaultDb: saved.source } : null)
  const redisTarget = found?.redis ?? (saved ? existing?.redis ?? null : null)
  const redis = useRedis ? redisTarget : null
  const values: Record<string, string | number | null> = {
    db: sampleDb(project),
    'pg.user': pg?.user ?? null,
    'pg.password': pg ? 'hidden' : null,
    'pg.port': pg?.port ?? null,
    'redis.index': redis ? 1 : null,
    'redis.port': redis?.port ?? null,
  }
  const parsed = rowsToVars(rows)

  const save = async () => {
    if (!pg || parsed.error) return
    setSaving(true)
    try {
      await requestJson('PUT', `/api/infra/envs/${encodeURIComponent(project)}`, {
        enabled: existing?.enabled ?? true,
        postgres: { container: pg.container, user: pg.user, port: pg.port, source },
        ...(existing?.copiedAt ? { copiedAt: existing.copiedAt } : {}),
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
      {found && !pg && <span style={{ fontSize: '12.5px', color: 'var(--ink-2)' }}>No Postgres running in {project}'s stacks. Use Turn on in the list below; it starts the Postgres for you.</span>}
      {saved && <span style={{ fontSize: '12px', color: 'var(--ink-3)' }}>The Postgres is stopped, so this shows the saved setup. Orky starts it on its own when the copy or a session needs it.</span>}
      {pg && (
        <>
          <div class="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '10px 14px' }}>
            <div class="flex flex-col" style={{ gap: '4px' }}>
              <span style={label}>Postgres</span>
              <span class="mono" style={{ fontSize: '12.5px', lineHeight: 1.5 }}>{pg.container}</span>
              <span style={muted}>user <span class="mono">{pg.user}</span> · port <span class="mono">{pg.port}</span></span>
            </div>
            <label class="flex flex-col" style={{ gap: '4px' }}>
              <span style={label}>Copy which database for sessions</span>
              <select value={source} onChange={(e) => setSource((e.target as HTMLSelectElement).value)} style={input}>
                {pg.databases.map(d => <option key={d} value={d}>{d}</option>)}
              </select>
            </label>
            <div class="flex flex-col" style={{ gap: '4px' }}>
              <span style={label}>Redis</span>
              {redisTarget
                ? <label class="flex items-start cursor-pointer" style={{ gap: '8px' }}>
                    <input type="checkbox" checked={useRedis} onChange={() => setUseRedis(!useRedis)} style={{ marginTop: '3px' }} />
                    <span class="flex flex-col" style={{ gap: '4px', minWidth: 0 }}>
                      <span class="mono" style={{ fontSize: '12.5px', lineHeight: 1.5 }}>{redisTarget.container}</span>
                      <span style={muted}>port <span class="mono">{redisTarget.port}</span> · an index per session</span>
                    </span>
                  </label>
                : <span style={muted}>none running</span>}
            </div>
          </div>
          <div class="flex flex-col" style={{ gap: '6px' }}>
            <span style={{ fontSize: '13px', fontWeight: 600 }}>Variables</span>
            <span style={{ fontSize: '12px', color: 'var(--ink-2)', lineHeight: 1.5 }}>Your app finds its database and Redis through variables such as DATABASE_URL. List the ones it reads, and Orky sets them in each session's terminal so that session uses its own copy. You never paste a value: pick what each one holds and Orky fills it in. Everything else stays in your .env.</span>
            <VarsEditor rows={rows} onChange={setRows} values={values} sample="Sample session ABC-123" />
          </div>
          {parsed.error && <span style={{ fontSize: '12px', color: 'var(--state-err)' }}>{parsed.error}</span>}
          <div class="flex items-center justify-end" style={{ gap: '8px' }}>
            <ActionButton size="sm" label="Cancel" variant="secondary" onClick={onCancel} />
            <ActionButton size="sm" label="Save" variant="primary" loading={saving} disabled={!source || !!parsed.error} onClick={save} />
          </div>
        </>
      )}
      {found && !pg && <div class="flex justify-end"><ActionButton size="sm" label="Close" variant="secondary" onClick={onCancel} /></div>}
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
  // a project with a Postgres somewhere in Docker: running, stopped, or only in its compose file; Turn on starts it when needed
  const available = overview.filter(o => o.state === 'ready' || o.state === 'stopped' || o.state === 'compose')
  const none = overview.filter(o => o.state === 'none')

  // detect, copy and switch on in one go
  const turnOn = async (project: string) => {
    setBusy(project)
    try {
      const r = await postJson<{ config: EnvConfig; copy: { size: number } | null; error?: string; files: string[] }>(`/api/infra/envs/${encodeURIComponent(project)}/turn-on`, {})
      const from = r.files.length ? `variables from ${r.files[0]}` : 'standard variables'
      if (r.copy) showToast(`${project} is on · base copy ${formatBytes(r.copy.size)} · ${from}`, 'success')
      else showToast(`${project} is set up but off: ${r.error ?? 'the base copy could not be made'}`, 'error')
      await Promise.all([load(), loadInfra(true)])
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
      await Promise.all([load(), loadInfra(true)])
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
        const copy = baseCopyState({ enabled: p.config.enabled, source: pg?.source ?? '', template: p.template, copiedAt: p.config.copiedAt, refreshDays: p.config.refreshDays, running: overview.find(o => o.project === p.project)?.running })
        return (
          <div key={p.project} class="flex flex-col" style={{ ...card, padding: '14px 18px', gap: '12px' }}>
            <div class="flex items-center flex-wrap" style={{ gap: '10px' }}>
              <i style={{ width: '4px', height: '20px', borderRadius: '2px', background: projectHue(p.project) }} />
              <span style={{ fontFamily: 'var(--serif)', fontSize: '18px', fontWeight: 600 }}>{p.project}</span>
              <span style={{ ...muted, color: copy.headlineTone === 'wait' ? 'var(--state-wait)' : muted.color }}>{copy.headline}</span>
              <span class="flex-1" />
              <button type="button" class="cursor-pointer" style={{ fontSize: '12.5px', color: 'var(--blue-2)', background: 'none', border: 0 }} onClick={() => setEditing(p.project)}>Settings</button>
              <ToggleSwitch checked={p.config.enabled} label={`Session environments for ${p.project}`} onChange={(on) => void toggle(p, on)} />
            </div>
            {pg && (
              <div class="flex items-center" style={{ gap: '14px' }}>
              <div class="flex items-center flex-wrap flex-1" style={{ gap: '6px 14px', fontSize: '12.5px', color: 'var(--ink-2)', minWidth: 0 }}>
                <span class="mono">{pg.container}</span>
                <span>base copy of</span>
                <span class="mono" style={{ color: 'var(--ink)' }}>{pg.source}</span>
                <span title={p.template?.template} style={{ fontSize: '12px', color: copy.copyTone === 'wait' ? 'var(--state-wait)' : 'var(--ink-3)' }}>{copy.copy}</span>
                {p.config.redis && <span style={muted}>· Redis <span class="mono">{p.config.redis.container}</span></span>}
              </div>
                <ActionButton size="sm" label={copy.action === 'refresh' ? 'Refresh copy' : 'Make base copy'} variant={copy.action === 'refresh' ? 'secondary' : 'primary'} loading={busy === p.project} onClick={() => makeTemplate(p.project)} />
              </div>
            )}
            <div class="flex flex-wrap" style={{ gap: '5px' }}>
              {Object.keys(p.config.vars).map(v => <span key={v} class="mono" style={{ fontSize: '11.5px', padding: '2px 7px', borderRadius: '6px', background: 'var(--well)', boxShadow: 'inset 0 0 0 1px var(--hair)', color: 'var(--ink-2)' }}>{v}</span>)}
            </div>
            {editing === p.project && <SetupForm project={p.project} existing={p.config} onCancel={() => setEditing(null)} onDone={() => { setEditing(null); void load() }} />}
            {envs.length > 0 && (
              <div class="flex flex-col" style={{ borderTop: '1px solid var(--hair)' }}>
                {envs.map(e => {
                  const st = status(e)
                  // no size when Postgres could not be asked (stopped): unknown, not empty
                  const size = e.db && p.sizes[e.db] !== undefined ? p.sizes[e.db] + (p.sizes[`test_${e.db}`] ?? 0) : null
                  return (
                    <div key={e.sessionDir} class="grid items-center" style={{ gridTemplateColumns: 'minmax(0, 1.2fr) minmax(0, 1fr) 80px 70px 90px auto', gap: '12px', padding: '8px 0', borderBottom: '1px solid var(--hair-soft)', fontSize: '12.5px' }}>
                      {st === 'gone'
                        ? <span class="mono truncate" style={{ color: 'var(--ink-2)' }}>{e.sessionDir}</span>
                        : <button type="button" class="mono truncate text-left cursor-pointer" style={{ color: 'var(--blue-2)', background: 'none', border: 0, padding: 0, fontSize: '12.5px' }} onClick={() => onOpenSession(e.project, e.sessionDir)}>{e.sessionDir}</button>}
                      <span class="mono truncate" style={{ color: 'var(--ink)' }}>{e.db ?? '—'}</span>
                      <span class="mono" style={muted} title={size === null ? 'Postgres stopped: size unknown' : undefined}>{size === null ? '—' : formatBytes(size)}</span>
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

      {available.length > 0 && (
        <div class="flex flex-col" style={{ ...card, padding: '4px 18px' }}>
          {available.map((o, idx) => (
            <div key={o.project} class="flex flex-col" style={{ borderTop: idx ? '1px solid var(--hair)' : 0, padding: '10px 0', gap: '8px' }}>
              <div class="flex items-center flex-wrap" style={{ gap: '10px' }}>
                <i style={{ width: '4px', height: '18px', borderRadius: '2px', background: projectHue(o.project) }} />
                <span style={{ fontSize: '15px', fontWeight: 600, minWidth: '120px' }}>{o.project}</span>
                <span class="flex-1" style={{ ...muted, minWidth: '200px' }}>{AVAILABLE_NOTE[o.state as 'ready' | 'stopped' | 'compose'](o)}</span>
                {editing !== o.project && o.state === 'ready' && <button type="button" style={linkBtn} onClick={() => setEditing(o.project)}>Set up by hand</button>}
                <ActionButton size="sm" label="Turn on" variant="primary" loading={busy === o.project} onClick={() => turnOn(o.project)} />
              </div>
              {editing === o.project && <SetupForm project={o.project} onCancel={() => setEditing(null)} onDone={() => { setEditing(null); void load() }} />}
            </div>
          ))}
        </div>
      )}

      {none.length > 0 && (
        <details style={muted}>
          <summary class="cursor-pointer" style={{ fontSize: '12.5px', color: 'var(--ink-3)' }}>{none.length} {none.length === 1 ? 'project has' : 'projects have'} no Postgres in Docker</summary>
          <p style={{ margin: '6px 0 0', lineHeight: 1.6 }}>{none.map(o => o.project).join(', ')}. Each shows up above once its Postgres runs in Docker.</p>
        </details>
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
