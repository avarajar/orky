import { type ComponentChildren, type FunctionComponent } from 'preact'
import { useEffect, useMemo, useState } from 'preact/hooks'
import { ActionButton, EmptyState, Modal, showToast } from '@forge-dev/ui'
import type { ActionResult, InfraReport, InfraSettings, InfraStack, InfraStatus, InfraVolume } from '@forge-dev/core'
import { errorText, postJson, requestJson } from '../config/api.js'
import { projectHue } from '../config/types.js'
import {
  CAN_GO, VERDICT, byProject, cleanupSteps, diskSegments, formatBytes, headline, heldWarning, meterCells, orphansPlan, pickedPlan, stackPlan,
  type CleanupStep, type ProjectGroup, type RemovePlan,
} from '../config/infra.js'
import { infra, loadInfra, watchInfraPage } from '../hooks/useInfra.js'
import { useNow } from '../hooks/useNow.js'
import { PageHeader } from '../components/PageHeader.js'
import { SessionEnvsPanel } from '../components/SessionEnvsPanel.js'
import type { CWSession } from '@forge-dev/core'

interface InfraProps {
  sessions: CWSession[]
  onOpenSession: (project: string, sessionDir: string) => void
}

const RUNTIME_LABEL: Record<string, string> = { kiri: 'Kiri', docker: 'Docker', custom: 'Docker' }

const muted = { fontSize: '13px', color: 'var(--ink-3)' }

function failures(results: ActionResult[]): string {
  const failed = results.filter(r => !r.ok)
  return failed.length ? ` · ${failed.length} failed: ${failed[0].error ?? ''}` : ''
}

function ago(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  return s < 60 ? `${s} s ago` : `${Math.round(s / 60)} min ago`
}

// a number and its unit, the unit smaller, as in "2.4 GB"
const Size: FunctionComponent<{ bytes: number; size?: number; color?: string }> = ({ bytes, size = 24, color }) => {
  const [n, unit] = formatBytes(bytes).split(' ')
  return (
    <span class="num" style={{ fontSize: `${size}px`, fontWeight: 600, letterSpacing: '-0.018em', lineHeight: 1.1, color }}>
      {n}<span style={{ fontSize: `${Math.round(size * 0.55)}px`, marginLeft: '2px' }}>{unit}</span>
    </span>
  )
}

const StateTag: FunctionComponent<{ token: string; children: ComponentChildren }> = ({ token, children }) => (
  <span class="sticker" style={{ '--c': `var(${token})` }}>{children}</span>
)

// the name truncates, the size never does
const Chip: FunctionComponent<{ children: ComponentChildren; title?: string; size?: number }> = ({ children, title, size }) => (
  <span class="o-pg-code" title={title} style={{ maxWidth: 'min(100%, 300px)' }}>
    <span class="truncate">{children}</span>
    {size !== undefined && <span class="shrink-0" style={{ color: 'var(--ink-3)' }}>{formatBytes(size)}</span>}
  </span>
)

// one dot per container, filled while it runs
const Pips: FunctionComponent<{ stack: InfraStack }> = ({ stack }) => (
  <span class="o-pg-pips" role="img" aria-label={`${stack.running} of ${stack.containers.length} running`}>
    {stack.containers.map(c => <i key={c.id} class={c.state === 'running' ? 'o-pg-up' : ''} title={`${c.name} · ${c.state}`} />)}
  </span>
)

const keptColor = (token: string) => `color-mix(in oklab, var(${token}) 40%, var(--ink-4))`

// what can go as one plain number, the disk meter, and the runtime's facts under them
const ReclaimPanel: FunctionComponent<{ status: InfraStatus; report: InfraReport }> = ({ status, report }) => {
  const now = useNow()
  const segments = diskSegments(report)
  const cells = meterCells(segments, 72)
  const canGo = report.totals.reclaimable
  const [n, unit] = formatBytes(canGo).split(' ')
  const legend = [...segments.filter(s => !s.canGo), ...segments.filter(s => s.canGo)]
  return (
    <section class="o-pg-set flex flex-col" style={{ gap: '18px', padding: '22px 24px' }} aria-label="Disk">
      <div class="flex flex-wrap items-center" style={{ gap: '10px 22px' }}>
        <span class="o-pg-total" style={{ color: canGo > 0 ? `var(${CAN_GO})` : undefined }}>{n}<small>{unit}</small></span>
        <div class="o-pg-t">
          <h2 class="o-pg-h">{canGo > 0 ? 'Can go right now' : 'Nothing to free'}</h2>
          <p class="o-pg-p">Orphaned stacks, unused images, loose volumes and build cache. Nothing an open session uses.</p>
        </div>
      </div>
      {cells.length > 0 && (
        <div class="flex flex-col" style={{ gap: '10px' }}>
          <div class="o-pg-disk" aria-hidden="true">
            {cells.map((c, i) => <i key={i} class={i > 0 && cells[i - 1].token !== c.token ? 'o-pg-edge' : ''} style={{ background: c.canGo ? `var(${c.token})` : keptColor(c.token) }} />)}
          </div>
          <div class="flex flex-wrap" style={{ gap: '4px 18px', fontSize: '13px', color: 'var(--ink-2)' }}>
            {legend.map(s => (
              <span key={s.key} class="inline-flex items-center" style={{ gap: '7px' }}>
                <span class="o-pg-dot" style={{ color: s.canGo ? `var(${s.token})` : keptColor(s.token) }} aria-hidden="true" />
                {s.label} <span class="num" style={{ color: 'var(--ink)' }}>{formatBytes(s.size)}</span>
              </span>
            ))}
          </div>
        </div>
      )}
      <dl class="o-pg-facts">
        <div>
          <dt>Runtime</dt>
          <dd>{RUNTIME_LABEL[status.runtime ?? 'docker']} <small>{[status.info?.cpus && `${status.info.cpus} CPUs`, status.info?.memory && `${formatBytes(status.info.memory)} memory`].filter(Boolean).join(' · ')}</small></dd>
        </div>
        <div>
          <dt>Containers running</dt>
          <dd class="num">{report.totals.running} of {report.totals.containers} <small>{report.stacks.length} stacks</small></dd>
        </div>
        <div>
          <dt>Disk held</dt>
          <dd class="num">{formatBytes(report.disk.total)} <small>images {formatBytes(report.disk.images)} · volumes {formatBytes(report.disk.volumes)}</small></dd>
        </div>
        <div>
          <dt>Kept here</dt>
          <dd class="num">{report.totals.images} images, {report.totals.volumes} volumes <small>read {ago(now - status.readAt)}</small></dd>
        </div>
      </dl>
    </section>
  )
}

const StepRow: FunctionComponent<{
  n: number
  step: CleanupStep
  report: InfraReport
  onStop: (stack: InfraStack) => void
  onRemove: (plan: RemovePlan) => void
  onPrune: () => void
  onProtect: (name: string, on: boolean) => void
  onOpenSession: (project: string, sessionDir: string) => void
}> = ({ n, step, report, onStop, onRemove, onPrune, onProtect, onOpenSession }) => {
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<Set<string> | null>(null)

  const list = step.kind === 'images' ? report.unusedImages.map(i => ({ id: i.id, label: i.tags.join(', ') || i.id.replace(/^sha256:/, '').slice(0, 12), size: i.size, protected: false, compose: i.compose }))
    : step.kind === 'volumes' ? report.looseVolumes.map(v => ({ id: v.name, label: v.name, size: v.size, protected: v.protected, compose: v.compose }))
    : []
  const choosable = list.filter(i => !i.protected)
  const selection = picked ?? new Set(choosable.map(i => i.id))
  const selected = choosable.filter(i => selection.has(i.id))
  const selectedSize = selected.reduce((s, i) => s + i.size, 0)
  const toggle = (id: string) => {
    const next = new Set(selection)
    if (next.has(id)) next.delete(id); else next.add(id)
    setPicked(next)
  }

  let title: ComponentChildren
  let detail: ComponentChildren
  let chips: ComponentChildren = null
  let action: ComponentChildren
  let figureLabel = 'Frees'
  let figure: ComponentChildren = <Size bytes={step.frees} color={`var(${CAN_GO})`} />
  let figureNote = ''

  if (step.kind === 'orphan' || step.kind === 'idle') {
    const s = step.stack
    title = <>{step.kind === 'orphan' ? 'Remove' : 'Stop'} <span class="mono" style={{ fontSize: '14px' }}>{s.name}</span></>
    detail = (
      <span class="inline-flex flex-wrap items-center" style={{ gap: '4px 8px' }}>
        {s.project && <span class="inline-flex items-center" style={{ gap: '6px' }}><span class="o-pg-dot" style={{ color: projectHue(s.project) }} aria-hidden="true" />{s.project}</span>}
        {s.session && <button type="button" class="o-pg-link" onClick={() => onOpenSession(s.session!.project, s.session!.sessionDir)}>{s.session.label}{s.session.status === 'done' ? ' (closed)' : ''}</button>}
        <span>{step.kind === 'idle' ? `${s.reason}. Stopping keeps the data, so a new session picks it up.` : `${s.reason}.`}</span>
      </span>
    )
    chips = <>{s.containers.slice(0, 3).map(c => <Chip key={c.id} title={c.image}>{step.kind === 'idle' ? 'stops ' : ''}{c.name}</Chip>)}{s.volumes.slice(0, 2).map(v => <Chip key={v.name} title={v.name} size={v.size}>{step.kind === 'idle' ? 'keeps ' : ''}{v.name}</Chip>)}</>
    if (step.kind === 'idle') {
      figureLabel = 'Stops'
      figure = <span class="num" style={{ fontSize: '24px', lineHeight: 1.1, fontWeight: 600, letterSpacing: '-0.018em', color: 'var(--state-wait)' }}>{s.running}<span style={{ fontSize: '13px', marginLeft: '4px' }}>{s.running === 1 ? 'container' : 'containers'}</span></span>
      figureNote = `${formatBytes(s.reclaimable)} kept for the next session`
      action = <button type="button" class="ui-btn" onClick={() => onStop(s)}>Stop</button>
    } else {
      figureNote = `${s.running} of ${s.containers.length} running`
      action = <button type="button" class="ui-btn ui-btn-destructive" onClick={() => onRemove(stackPlan(s))}>Remove…</button>
    }
  } else if (step.kind === 'images' || step.kind === 'volumes') {
    const noun = step.kind === 'images' ? (step.count === 1 ? 'unused image' : 'unused images') : (step.count === 1 ? 'loose volume' : 'loose volumes')
    title = <>Remove {step.count} {noun}</>
    detail = step.kind === 'images'
      ? <>No container uses them. A rebuild pulls them again.</>
      : <>No container mounts them.{step.kept > 0 && <> {step.kept} protected {step.kept === 1 ? 'volume stays' : 'volumes stay'}.</>}</>
    chips = <>{list.slice(0, 3).map(i => <Chip key={i.id} title={i.label} size={i.size}>{i.label}</Chip>)}{list.length > 3 && <button type="button" class="o-pg-link" onClick={() => setOpen(true)}>+{list.length - 3} more</button>}</>
    figure = <Size bytes={open ? selectedSize : step.frees} color={`var(${CAN_GO})`} />
    figureNote = open ? `${selected.length} of ${choosable.length} picked` : `${step.count} of ${step.kind === 'images' ? report.totals.images : report.totals.volumes}`
    const plan = pickedPlan(report, step.kind, selection)
    action = (
      <div class="flex flex-col items-stretch" style={{ gap: '6px' }}>
        <button type="button" class="ui-btn ui-btn-danger" disabled={!plan} onClick={() => plan && onRemove(plan)}>{open ? `Remove ${selected.length}…` : step.kind === 'images' ? 'Remove all…' : 'Remove unprotected…'}</button>
        <button type="button" class="o-pg-link" style={{ alignSelf: 'center' }} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide list' : 'Pick which'}</button>
      </div>
    )
  } else {
    title = <>Prune the build cache</>
    detail = <>{step.entries} entries no build is using.</>
    figureNote = `${step.entries} entries`
    action = <button type="button" class="ui-btn" onClick={onPrune}>Prune</button>
  }

  return (
    <div class="o-pg-step">
      <span class="o-pg-num">{n}</span>
      <div class="flex flex-col min-w-0" style={{ gap: '5px' }}>
        <div class="flex items-center flex-wrap" style={{ gap: '4px 10px' }}>
          <h3 style={{ fontSize: '15px', fontWeight: 600, overflowWrap: 'anywhere' }}>{title}</h3>
          {step.kind === 'orphan' && <StateTag token={CAN_GO}>Orphaned</StateTag>}
          {step.kind === 'idle' && <StateTag token="--state-wait">Idle</StateTag>}
        </div>
        <div class="o-pg-p">{detail}</div>
        {chips && <div class="flex flex-wrap items-center" style={{ gap: '6px' }}>{chips}</div>}
      </div>
      <div class="flex flex-col items-end" style={{ gap: '2px', textAlign: 'right' }}>
        <span class="o-pg-sm">{figureLabel}</span>
        {figure}
        {figureNote && <span class="o-pg-sm">{figureNote}</span>}
      </div>
      <div class="o-pg-act flex flex-col items-stretch">{action}</div>
      {open && list.length > 0 && (
        <div class="o-pg-pick">
          {list.map(i => (
            <label key={i.id} style={{ opacity: i.protected ? 0.65 : 1, cursor: i.protected ? 'default' : 'pointer' }}>
              <input type="checkbox" disabled={i.protected} checked={!i.protected && selection.has(i.id)} onChange={() => toggle(i.id)} style={{ accentColor: `var(${CAN_GO})` }} />
              <span class="mono truncate flex-1">{i.label}</span>
              {i.compose && <span style={muted}>from {i.compose}</span>}
              <span class="mono" style={{ ...muted, minWidth: '64px', textAlign: 'right' }}>{formatBytes(i.size)}</span>
              {step.kind === 'volumes' && (
                <button type="button" class="o-pg-link" aria-pressed={i.protected} style={{ color: i.protected ? 'var(--ok)' : 'var(--ink-2)', minWidth: '64px', textAlign: 'right' }} onClick={(e) => { e.preventDefault(); onProtect(i.id, !i.protected) }}>
                  {i.protected ? 'Protected' : 'Protect'}
                </button>
              )}
            </label>
          ))}
        </div>
      )}
    </div>
  )
}

const VolumeLine: FunctionComponent<{ volume: InfraVolume; onProtect: (name: string, on: boolean) => void }> = ({ volume, onProtect }) => (
  <div class="flex items-center" style={{ gap: '10px', fontSize: '13px', padding: '3px 0' }}>
    <span class="i-lucide-database shrink-0" aria-hidden="true" style={{ width: '13px', height: '13px', color: 'var(--ink-3)' }} />
    <span class="mono truncate flex-1">{volume.name}</span>
    <span class="mono" style={muted}>{formatBytes(volume.size)}</span>
    <button type="button" class="o-pg-link" aria-pressed={volume.protected} style={{ color: volume.protected ? 'var(--ok)' : 'var(--ink-2)', minWidth: '64px', textAlign: 'right' }} title={volume.protected ? 'Orky never removes it. Click to allow removing it.' : 'Never remove this volume'} onClick={() => onProtect(volume.name, !volume.protected)}>
      {volume.protected ? 'Protected' : 'Protect'}
    </button>
  </div>
)

const StackLine: FunctionComponent<{
  stack: InfraStack
  onStop: (stack: InfraStack) => void
  onRemove: (plan: RemovePlan) => void
  onProtect: (name: string, on: boolean) => void
  onOpenSession: (project: string, sessionDir: string) => void
}> = ({ stack, onStop, onRemove, onProtect, onOpenSession }) => {
  const [open, setOpen] = useState(false)
  const v = VERDICT[stack.verdict]
  const token = stack.verdict === 'orphan' ? CAN_GO : stack.verdict === 'stopped' ? '--ink-3' : v.token
  return (
    <div class="o-pg-stackrow">
      <button type="button" aria-expanded={open} aria-label={open ? 'Hide containers and volumes' : 'Show containers and volumes'} class="grid place-items-center cursor-pointer" style={{ width: '28px', height: '28px', margin: '0 -4px', borderRadius: '50%', color: 'var(--ink-3)' }} onClick={() => setOpen(!open)}>
        <span class={open ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'} aria-hidden="true" style={{ width: '16px', height: '16px' }} />
      </button>
      <span title={v.hint}><StateTag token={token}>{v.label}</StateTag></span>
      <div class="o-pg-t o-pg-id">
        <b class="mono truncate" style={{ fontSize: '13px' }} title={stack.name}>{stack.name}</b>
        <small>
          {stack.session
            ? <button type="button" class="o-pg-link" onClick={() => onOpenSession(stack.session!.project, stack.session!.sessionDir)}>{stack.session.label}{stack.session.status === 'done' ? ' (closed)' : ''}</button>
            : 'no session'}
          {' · '}{stack.reason}
        </small>
      </div>
      <div class="o-pg-run flex flex-col" style={{ gap: '5px' }}>
        <Pips stack={stack} />
        <span class="o-pg-sm num">{stack.running} of {stack.containers.length} running</span>
      </div>
      <div class="o-pg-hold flex flex-col items-end">
        <span class="num" style={{ fontSize: '14px' }}>{formatBytes(stack.reclaimable)}</span>
        <span class="o-pg-sm">held</span>
      </div>
      <div class="o-pg-act flex items-center justify-end" style={{ gap: '6px' }}>
        {stack.running > 0 && <button type="button" class="ui-btn ui-btn-sm" onClick={() => onStop(stack)}>Stop</button>}
        {(stack.verdict === 'orphan' || stack.running === 0) && <button type="button" class="ui-btn ui-btn-sm ui-btn-danger" onClick={() => onRemove(stackPlan(stack))}>Remove…</button>}
      </div>
      {open && (
        <div class="o-pg-stackin">
          <div class="flex flex-col min-w-0" style={{ gap: '2px' }}>
            <span style={muted}>Containers</span>
            {stack.containers.map(c => (
              <div key={c.id} class="flex items-center" style={{ gap: '8px', fontSize: '13px', padding: '2px 0' }}>
                <span class="o-pg-pips" aria-hidden="true"><i class={c.state === 'running' ? 'o-pg-up' : ''} /></span>
                <span class="mono truncate">{c.name}</span>
                <span class="mono truncate flex-1 o-pg-sm">{c.image}</span>
                <span class="o-pg-sm">{c.state}</span>
              </div>
            ))}
            {stack.folder && <span class="mono truncate o-pg-sm" style={{ paddingTop: '4px' }} title={stack.folder}>{stack.folder}</span>}
          </div>
          <div class="flex flex-col min-w-0" style={{ gap: '2px' }}>
            <span style={muted}>Volumes</span>
            {stack.volumes.length === 0 && <span style={muted}>none</span>}
            {stack.volumes.map(v => <VolumeLine key={v.name} volume={v} onProtect={onProtect} />)}
          </div>
        </div>
      )}
    </div>
  )
}

const ProjectBlock: FunctionComponent<{ group: ProjectGroup; children: ComponentChildren }> = ({ group, children }) => (
  <section class="o-pg-sect" aria-label={group.project ?? 'Outside projects'}>
    <div class="o-pg-hd">
      <h3 class="o-pg-h" style={{ color: group.project ? `color-mix(in oklab, ${projectHue(group.project)} 72%, var(--ink))` : undefined }}>{group.project ?? 'Outside projects'}</h3>
      <span class="o-pg-p">
        {group.stacks.length} {group.stacks.length === 1 ? 'stack' : 'stacks'}
        {group.project ? ` · ${group.openSessions ? `${group.openSessions} open ${group.openSessions === 1 ? 'session' : 'sessions'}` : 'no open session'}` : ' · started by hand or by tools'}
      </span>
      <span class="num" style={muted}>{formatBytes(group.held)} on disk</span>
      {group.canGo > 0 && <span class="num" style={{ fontSize: '13px', color: `var(${CAN_GO})` }}>{formatBytes(group.canGo)} can go</span>}
    </div>
    <div class="o-pg-set o-pg-rows">{children}</div>
  </section>
)

const ConfirmRemove: FunctionComponent<{ plan: RemovePlan | null; busy: boolean; runtime: string; onCancel: () => void; onConfirm: (extraVolumes: string[]) => void }> = ({ plan, busy, runtime, onCancel, onConfirm }) => {
  const [extra, setExtra] = useState<Set<string>>(new Set())
  useEffect(() => setExtra(new Set()), [plan])
  const extraSize = (plan?.optionalVolumes ?? []).filter(v => extra.has(v.name)).reduce((n, v) => n + v.size, 0)
  const total = (plan?.size ?? 0) + extraSize
  const toggle = (name: string) => { const next = new Set(extra); if (next.has(name)) next.delete(name); else next.add(name); setExtra(next) }
  return (
  <Modal
    open={!!plan}
    title={plan?.title ?? ''}
    onClose={onCancel}
    footer={(
      <div class="flex flex-wrap items-center justify-end w-full" style={{ gap: '8px' }}>
        <ActionButton label="Cancel" variant="secondary" onClick={onCancel} />
        <ActionButton label={total > 0 ? `Remove · frees ${formatBytes(total)}` : 'Remove'} variant="destructive" loading={busy} onClick={() => onConfirm([...extra])} />
      </div>
    )}
  >
    {plan && (
      <div class="flex flex-col" style={{ gap: '12px' }}>
        {plan.warning && <p class="o-pg-note o-pg-amber">{plan.warning}</p>}
        {/* the warning says what removal does to the sessions in it; the generic line would contradict it */}
        {!plan.warning && <p class="o-pg-p">
          {plan.optionalVolumes ? 'Containers come back with the next compose up. Volumes stay unless you tick them.' : 'This cannot be undone. Data in these volumes is lost.'}
        </p>}
        <div class="o-pg-pick" style={{ padding: '10px 14px' }}>
          {plan.lines.map((l, i) => (
            <div key={i} class="flex items-center" style={{ gap: '10px', padding: '2px 0', fontSize: '13px', opacity: l.kept ? 0.6 : 1 }}>
              <span class="mono truncate flex-1">{l.label}</span>
              {l.kept ? <span style={{ fontSize: '13px', color: 'var(--ok)' }}>protected, kept</span> : l.size !== undefined && <span class="mono" style={muted}>{formatBytes(l.size)}</span>}
            </div>
          ))}
        </div>
        {plan.optionalVolumes && plan.optionalVolumes.length > 0 && (
          <div class="flex flex-col" style={{ gap: '4px' }}>
            <span class="o-pg-p">Also remove these volumes? Their data is lost.</span>
            {plan.optionalVolumes.map(v => (
              <label key={v.name} class="flex items-center" style={{ gap: '10px', fontSize: '13px', cursor: 'pointer', padding: '3px 0' }}>
                <input type="checkbox" checked={extra.has(v.name)} onChange={() => toggle(v.name)} style={{ accentColor: `var(${CAN_GO})` }} />
                <span class="mono truncate flex-1">{v.name}</span>
                <span class="mono" style={{ ...muted, color: v.size >= 1024 ** 3 ? 'var(--state-wait)' : 'var(--ink-3)' }}>{formatBytes(v.size)}{v.size >= 1024 ** 3 ? ' of data' : ''}</span>
              </label>
            ))}
          </div>
        )}
        {total > 0 && (
          <div class="flex items-baseline justify-between" style={{ gap: '12px' }}>
            <span class="o-pg-p">Frees on the {runtime} disk</span>
            <Size bytes={total} size={22} color={`var(${CAN_GO})`} />
          </div>
        )}
      </div>
    )}
  </Modal>
  )
}

export const Infra: FunctionComponent<InfraProps> = ({ sessions, onOpenSession }) => {
  const [plan, setPlan] = useState<RemovePlan | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => watchInfraPage(), [])

  const status = infra.value
  const report = status?.report ?? null
  const runtime = RUNTIME_LABEL[status?.runtime ?? 'docker']
  const steps = useMemo(() => (report ? cleanupSteps(report) : []), [report])
  const groups = useMemo(() => (report ? byProject(report) : []), [report])
  const orphans = report ? orphansPlan(report) : null

  const refresh = () => loadInfra(true)

  const [stopAsk, setStopAsk] = useState<InfraStack | null>(null)
  // a stack holding open sessions' environments asks first: stopping it cuts those sessions off their databases
  const askStop = (stack: InfraStack) => { if (stack.holds?.length) setStopAsk(stack); else void stop(stack) }
  const stop = async (stack: InfraStack) => {
    setStopAsk(null)
    try {
      const { results } = await postJson<{ results: ActionResult[] }>('/api/infra/stop', { containers: stack.containers.filter(c => c.state === 'running').map(c => c.id) })
      showToast(`Stopped ${stack.name}${failures(results)}`, results.every(r => r.ok) ? 'success' : 'error')
    } catch (err) { showToast(errorText(err), 'error') }
    await refresh()
  }

  const remove = async (extraVolumes: string[] = []) => {
    if (!plan) return
    setBusy(true)
    try {
      const { results, skipped } = await postJson<{ results: ActionResult[]; skipped: string[] }>('/api/infra/remove', { confirm: true, containers: plan.containers, volumes: [...plan.volumes, ...extraVolumes], images: plan.images })
      const ok = results.filter(r => r.ok).length
      showToast(`Removed ${ok} of ${results.length}${skipped.length ? `, kept ${skipped.length} protected` : ''}${failures(results)}`, results.every(r => r.ok) ? 'success' : 'error')
      setPlan(null)
    } catch (err) { showToast(errorText(err), 'error') }
    setBusy(false)
    await refresh()
  }

  const protect = async (name: string, on: boolean) => {
    try {
      const current = await requestJson<InfraSettings>('GET', '/api/infra/settings')
      const protectedVolumes = on ? [...current.protectedVolumes, name] : current.protectedVolumes.filter(v => v !== name)
      await requestJson('PUT', '/api/infra/settings', { ...current, protectedVolumes })
      showToast(on ? `${name} is protected` : `${name} can be removed again`, 'info')
    } catch (err) { showToast(errorText(err), 'error') }
    await refresh()
  }

  const pruneCache = async () => {
    try {
      const { reclaimed } = await postJson<{ reclaimed: number }>('/api/infra/prune-build-cache', { confirm: true })
      showToast(`Build cache pruned · ${formatBytes(reclaimed)} freed`, 'success')
    } catch (err) { showToast(errorText(err), 'error') }
    await refresh()
  }

  const head = report ? headline(report) : null

  return (
    <>
      <PageHeader title="Infra" subtitle={head ? <>{head.lead}{head.amount && <> <span style={{ color: `var(${CAN_GO})`, fontWeight: 600 }}>{head.amount}</span>.</>}</> : !status ? 'Reading Docker' : !status.reachable ? `${runtime} is not reachable` : undefined}>
        <button type="button" class="ui-btn" onClick={refresh}><span class="i-lucide-refresh-cw" aria-hidden="true" style={{ width: '14px', height: '14px' }} />Refresh</button>
      </PageHeader>

      <div class="o-pg-col">
      {status?.cli && !status.cli.matches && (
        <div class="o-pg-note o-pg-amber flex items-center flex-wrap" style={{ gap: '10px 14px' }}>
          <span class="i-lucide-alert-triangle shrink-0" aria-hidden="true" style={{ width: '16px', height: '16px' }} />
          <span class="flex-1" style={{ minWidth: '240px' }}>
            The <code>docker</code> command on this Mac points to <b>{status.cli.current}</b>, not {runtime}. Orky's sessions still use {runtime}, but anything typed in another terminal goes to {status.cli.current}.
          </span>
          {status.cli.fixable && (
            <button type="button" class="ui-btn ui-btn-sm" onClick={async () => {
              try { const r = await postJson<{ context: string }>('/api/infra/use-context', {}); showToast(`docker now points to ${r.context}`, 'success') } catch (err) { showToast(errorText(err), 'error') }
              await refresh()
            }}>Use {runtime}</button>
          )}
        </div>
      )}

      {status && !status.reachable && (
        <p class="o-pg-note o-pg-red">
          {status.error}{status.socket ? <> (socket <code>{status.socket}</code>)</> : null}. With Kiri, run <code>kiri start</code>.
        </p>
      )}

      {status && report && (
        <div class="o-pg-sect" style={{ gap: '8px' }}>
          <ReclaimPanel status={status} report={report} />
          {status.socket && <p class="o-pg-sm mono" style={{ padding: '0 2px', overflowWrap: 'anywhere' }}>{status.socket.replace(/^\/Users\/[^/]+/, '~')}</p>}
        </div>
      )}

      {report && steps.length > 0 && (
        <section class="o-pg-sect">
          <div class="o-pg-hd">
            <h2 class="o-pg-h">Do these, in order</h2>
            <span class="o-pg-p">Each one says what goes before it goes</span>
            {orphans && orphans.containers.length > 1 && <button type="button" class="ui-btn ui-btn-sm" onClick={() => setPlan(orphans)}>Remove all orphans · {formatBytes(orphans.size)}</button>}
          </div>
          <div class="o-pg-set o-pg-rows">{steps.map((step, i) => (
            <StepRow key={step.kind === 'orphan' || step.kind === 'idle' ? step.stack.key : step.kind} n={i + 1} step={step} report={report}
              onStop={askStop} onRemove={setPlan} onPrune={pruneCache} onProtect={protect} onOpenSession={onOpenSession} />
          ))}</div>
        </section>
      )}

      {report && report.stacks.length === 0 && (
        <EmptyState icon="i-lucide-container" title="No containers" description={`Nothing runs on ${runtime} yet. Stacks your sessions start show up here.`} />
      )}

      {report && groups.length > 0 && (
        <section class="o-pg-stack" style={{ gap: '20px' }}>
          <div class="o-pg-hd" style={{ padding: '0 2px' }}>
            <h2 class="o-pg-h" style={{ fontSize: '17px' }}>By project</h2>
            <span class="o-pg-p">Compose stacks matched to your sessions</span>
          </div>
          {groups.map(g => (
            <ProjectBlock key={g.project ?? '-'} group={g}>
              {g.stacks.map(s => <StackLine key={s.key} stack={s} onStop={askStop} onRemove={setPlan} onProtect={protect} onOpenSession={onOpenSession} />)}
            </ProjectBlock>
          ))}
        </section>
      )}

      {report && <SessionEnvsPanel report={report} sessions={sessions} onOpenSession={onOpenSession} />}

      <ConfirmRemove plan={plan} busy={busy} runtime={runtime} onCancel={() => setPlan(null)} onConfirm={remove} />
      <Modal
        open={!!stopAsk}
        title={`Stop ${stopAsk?.name ?? ''}?`}
        onClose={() => setStopAsk(null)}
        footer={(
          <div class="flex items-center justify-end w-full" style={{ gap: '8px' }}>
            <ActionButton label="Cancel" variant="secondary" onClick={() => setStopAsk(null)} />
            <ActionButton label="Stop anyway" variant="destructive" onClick={() => { if (stopAsk) void stop(stopAsk) }} />
          </div>
        )}
      >
        {stopAsk && <p class="o-pg-p">{heldWarning(stopAsk, 'stop')}</p>}
      </Modal>
      </div>
    </>
  )
}
