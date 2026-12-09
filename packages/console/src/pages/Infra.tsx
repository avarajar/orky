import { type ComponentChildren, type FunctionComponent } from 'preact'
import { useEffect, useMemo, useState } from 'preact/hooks'
import { ActionButton, EmptyState, Modal, showToast } from '@forge-dev/ui'
import type { ActionResult, InfraReport, InfraSettings, InfraStack, InfraStatus, InfraVolume } from '@forge-dev/core'
import { errorText, postJson, requestJson } from '../config/api.js'
import { pageCard as card, pageNote as note, projectHue, soft } from '../config/types.js'
import {
  CAN_GO, VERDICT, byProject, cleanupSteps, diskSegments, formatBytes, headline, heldWarning, meterCells, orphansPlan, pickedPlan, stackPlan,
  type CleanupStep, type ProjectGroup, type RemovePlan,
} from '../config/infra.js'
import { infra, loadInfra, watchInfraPage } from '../hooks/useInfra.js'
import { useNow } from '../hooks/useNow.js'
import { SessionEnvsPanel } from '../components/SessionEnvsPanel.js'
import type { CWSession } from '@forge-dev/core'

interface InfraProps {
  sessions: CWSession[]
  onOpenSession: (project: string, sessionDir: string) => void
}

const RUNTIME_LABEL: Record<string, string> = { kiri: 'Kiri', docker: 'Docker', custom: 'Docker' }

const muted = { fontSize: '12px', color: 'var(--ink-3)' }
const link = { fontSize: '12.5px', color: 'var(--blue-2)', background: 'none', border: 0, padding: 0, cursor: 'pointer' }
const sectionTitle = { fontFamily: 'var(--serif)', fontSize: '21px', fontWeight: 600, letterSpacing: '-0.02em' }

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
    <span class="num" style={{ fontFamily: 'var(--serif)', fontSize: `${size}px`, fontWeight: 600, letterSpacing: '-0.02em', lineHeight: 1, color }}>
      {n}<span style={{ fontSize: `${Math.round(size * 0.55)}px`, marginLeft: '2px' }}>{unit}</span>
    </span>
  )
}

const Sticker: FunctionComponent<{ token: string; small?: boolean; children: ComponentChildren }> = ({ token, small, children }) => (
  <span class="sticker" style={{ '--c': `var(${token})`, ...(small ? { height: '20px', fontSize: '11px', padding: '0 8px 0 6px', borderRadius: '7px' } : {}) }}>{children}</span>
)

// the name truncates, the size never does
const Chip: FunctionComponent<{ children: ComponentChildren; title?: string; size?: number }> = ({ children, title, size }) => (
  <span class="mono inline-flex items-center" title={title} style={{ maxWidth: '300px', gap: '6px', fontSize: '11.5px', color: 'var(--ink-2)', padding: '2px 7px', borderRadius: '6px', background: 'var(--well)', boxShadow: 'inset 0 0 0 1px var(--hair)' }}>
    <span class="truncate">{children}</span>
    {size !== undefined && <span style={{ color: 'var(--ink-3)', flexShrink: 0 }}>{formatBytes(size)}</span>}
  </span>
)

// one pip per container, lit while it runs
const Pips: FunctionComponent<{ stack: InfraStack }> = ({ stack }) => (
  <span class="flex flex-wrap" style={{ gap: '3px', maxWidth: '120px' }} aria-label={`${stack.running} of ${stack.containers.length} running`}>
    {stack.containers.map(c => (
      <i key={c.id} title={`${c.name} · ${c.state}`} style={{
        width: '8px', height: '8px', borderRadius: '2px',
        background: c.state === 'running' ? 'var(--state-work)' : 'var(--led-dim)',
        boxShadow: c.state === 'running' ? '0 0 6px color-mix(in srgb, var(--state-work) 55%, transparent)' : 'none',
      }} />
    ))}
  </span>
)

const Instrument: FunctionComponent<{ label: string; aside?: ComponentChildren; children: ComponentChildren }> = ({ label, aside, children }) => (
  <div class="flex flex-col min-w-0" style={{ gap: '8px', padding: '14px 16px', borderLeft: '1px solid var(--hair)' }}>
    <div class="flex items-center justify-between" style={{ gap: '8px' }}>
      <span style={{ fontSize: '12px', fontWeight: 500, color: 'var(--ink-3)' }}>{label}</span>
      {aside && <span class="mono" style={{ fontSize: '11px', color: 'var(--ink-4)' }}>{aside}</span>}
    </div>
    {children}
  </div>
)

// the big number, the disk meter, and the runtime's instruments beside them
const ReclaimPanel: FunctionComponent<{ status: InfraStatus; report: InfraReport }> = ({ status, report }) => {
  const now = useNow()
  const segments = diskSegments(report)
  const cells = meterCells(segments, 72)
  const canGo = report.totals.reclaimable
  const [n, unit] = formatBytes(canGo).split(' ')
  const kept = segments.filter(s => !s.canGo)
  const free = segments.filter(s => s.canGo)
  return (
    <section class="grid" style={{ ...card, gridTemplateColumns: 'minmax(0, 1.9fr) minmax(0, 1fr)', overflow: 'hidden' }}>
      <div class="flex flex-col" style={{ gap: '14px', padding: '18px 22px 16px' }}>
        <div class="flex items-center" style={{ gap: '16px' }}>
          <span class="led" style={{ '--lc': `var(${canGo > 0 ? CAN_GO : '--ink-3'})`, height: '62px', padding: '0 16px', borderRadius: '14px', fontSize: '46px', alignItems: 'baseline', gap: '8px' }}>
            {n}<span style={{ fontSize: '20px', opacity: 0.8 }}>{unit}</span>
          </span>
          <div class="flex flex-col flex-1" style={{ gap: '3px', minWidth: '240px' }}>
            <b style={{ fontFamily: 'var(--serif)', fontSize: '17px', fontWeight: 600 }}>{canGo > 0 ? 'Can go right now' : 'Nothing to free'}</b>
            <span style={muted}>Orphaned stacks, unused images, loose volumes and build cache. Nothing an open session uses.</span>
          </div>
        </div>
        {cells.length > 0 && (
          <>
            <div class="flex" style={{ gap: '2px', padding: '6px', borderRadius: '11px', background: 'var(--led-bg)', boxShadow: 'inset 0 2px 6px var(--led-inset), inset 0 0 0 1px var(--hair-soft)' }} aria-hidden="true">
              {cells.map((c, i) => (
                <i key={i} style={{ flex: 1, height: '22px', borderRadius: '3px', background: c.canGo ? `var(${c.token})` : `color-mix(in srgb, var(${c.token}) 38%, var(--led-dim))`, boxShadow: c.canGo ? `0 0 6px color-mix(in srgb, var(${c.token}) 45%, transparent)` : 'none' }} />
              ))}
            </div>
            <div class="flex flex-wrap justify-between" style={{ gap: '8px 18px', fontSize: '12px', color: 'var(--ink-2)' }}>
              <span class="flex flex-wrap" style={{ gap: '6px 14px' }}>
                {kept.map(s => <span key={s.key} class="inline-flex items-center" style={{ gap: '6px' }}><i style={{ width: '12px', height: '9px', borderRadius: '2px', background: `color-mix(in srgb, var(${s.token}) 38%, var(--led-dim))` }} />{s.label} <span class="mono" style={{ color: 'var(--ink)' }}>{formatBytes(s.size)}</span></span>)}
              </span>
              <span class="flex flex-wrap" style={{ gap: '6px 14px' }}>
                {free.map(s => <span key={s.key} class="inline-flex items-center" style={{ gap: '6px' }}><i style={{ width: '12px', height: '9px', borderRadius: '2px', background: `var(${s.token})` }} />{s.label} <span class="mono" style={{ color: 'var(--ink)' }}>{formatBytes(s.size)}</span></span>)}
              </span>
            </div>
          </>
        )}
      </div>
      <div class="grid" style={{ gridTemplateRows: 'auto auto auto' }}>
        <Instrument label="Runtime" aside={`read ${ago(now - status.readAt)}`}>
          <span class="flex items-center" style={{ gap: '8px' }}>
            <i style={{ width: '9px', height: '9px', borderRadius: '50%', background: 'var(--state-work)', boxShadow: '0 0 8px var(--state-work)' }} />
            <b style={{ fontFamily: 'var(--serif)', fontSize: '18px', fontWeight: 600 }}>{RUNTIME_LABEL[status.runtime ?? 'docker']}</b>
            <span style={muted}>{[status.info?.cpus && `${status.info.cpus} CPUs`, status.info?.memory && `${formatBytes(status.info.memory)} memory`].filter(Boolean).join(' · ')}</span>
          </span>
        </Instrument>
        <Instrument label="Containers running" aside={`${report.totals.images} images · ${report.totals.volumes} volumes`}>
          <span class="flex items-center" style={{ gap: '10px' }}>
            <span class="led" style={{ '--lc': 'var(--state-work)' }}>{report.totals.running}</span>
            <span style={muted}>of {report.totals.containers}</span>
            <span class="flex flex-wrap" style={{ gap: '2px', flex: 1 }}>
              {Array.from({ length: Math.min(report.totals.containers, 40) }, (_, i) => (
                <i key={i} style={{ width: '5px', height: '12px', borderRadius: '1.5px', background: i < report.totals.running ? 'var(--state-work)' : 'var(--led-dim)' }} />
              ))}
            </span>
          </span>
        </Instrument>
        <Instrument label="Disk held">
          <span class="flex items-baseline" style={{ gap: '8px' }}>
            <Size bytes={report.disk.total} size={20} />
            <span style={muted}>images {formatBytes(report.disk.images)} · volumes {formatBytes(report.disk.volumes)}</span>
          </span>
        </Instrument>
      </div>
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
  const token = step.kind === 'idle' ? '--state-wait' : CAN_GO
  const strong = step.kind === 'orphan' || step.kind === 'idle'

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
    title = <>{step.kind === 'orphan' ? 'Remove' : 'Stop'} <span class="mono" style={{ fontSize: '15px' }}>{s.name}</span></>
    detail = (
      <span class="inline-flex flex-wrap items-center" style={{ gap: '4px 8px' }}>
        {s.project && <span class="inline-flex items-center" style={{ gap: '6px' }}><i style={{ width: '3px', height: '12px', borderRadius: '2px', background: projectHue(s.project) }} />{s.project}</span>}
        {s.session && <button type="button" style={link} onClick={() => onOpenSession(s.session!.project, s.session!.sessionDir)}>{s.session.label}{s.session.status === 'done' ? ' (closed)' : ''}</button>}
        <span>{step.kind === 'idle' ? `${s.reason}. Stopping keeps the data, so a new session picks it up.` : `${s.reason}.`}</span>
      </span>
    )
    chips = <>{s.containers.slice(0, 3).map(c => <Chip key={c.id} title={c.image}>{step.kind === 'idle' ? 'stops ' : ''}{c.name}</Chip>)}{s.volumes.slice(0, 2).map(v => <Chip key={v.name} title={v.name} size={v.size}>{step.kind === 'idle' ? 'keeps ' : ''}{v.name}</Chip>)}</>
    if (step.kind === 'idle') {
      figureLabel = 'Stops'
      figure = <span style={{ fontFamily: 'var(--serif)', fontSize: '24px', fontWeight: 600, color: 'var(--state-wait)' }}>{s.running}<span style={{ fontSize: '13px', marginLeft: '4px' }}>{s.running === 1 ? 'container' : 'containers'}</span></span>
      figureNote = `${formatBytes(s.reclaimable)} kept for the next session`
      action = <button type="button" class="infra-btn warm" onClick={() => onStop(s)}>Stop</button>
    } else {
      figureNote = `${s.running} of ${s.containers.length} running`
      action = <button type="button" class="infra-btn danger" onClick={() => onRemove(stackPlan(s))}>Remove…</button>
    }
  } else if (step.kind === 'images' || step.kind === 'volumes') {
    const noun = step.kind === 'images' ? (step.count === 1 ? 'unused image' : 'unused images') : (step.count === 1 ? 'loose volume' : 'loose volumes')
    title = <>Remove {step.count} {noun}</>
    detail = step.kind === 'images'
      ? <>No container uses them. A rebuild pulls them again.</>
      : <>No container mounts them.{step.kept > 0 && <> {step.kept} protected {step.kept === 1 ? 'volume stays' : 'volumes stay'}.</>}</>
    chips = <>{list.slice(0, 3).map(i => <Chip key={i.id} title={i.label} size={i.size}>{i.label}</Chip>)}{list.length > 3 && <button type="button" style={link} onClick={() => setOpen(true)}>+{list.length - 3} more</button>}</>
    figure = <Size bytes={open ? selectedSize : step.frees} color={`var(${CAN_GO})`} />
    figureNote = open ? `${selected.length} of ${choosable.length} picked` : `${step.count} of ${step.kind === 'images' ? report.totals.images : report.totals.volumes}`
    const plan = pickedPlan(report, step.kind, selection)
    action = (
      <div class="flex flex-col items-stretch" style={{ gap: '6px' }}>
        <button type="button" class="infra-btn danger" disabled={!plan} onClick={() => plan && onRemove(plan)}>{open ? `Remove ${selected.length}…` : step.kind === 'images' ? 'Remove all…' : 'Remove unprotected…'}</button>
        <button type="button" style={{ ...link, alignSelf: 'center' }} onClick={() => setOpen(!open)}>{open ? 'Hide list' : 'Pick which'}</button>
      </div>
    )
  } else {
    title = <>Prune the build cache</>
    detail = <>{step.entries} entries no build is using.</>
    figureNote = `${step.entries} entries`
    action = <button type="button" class="infra-btn" onClick={onPrune}>Prune</button>
  }

  return (
    <div style={{
      ...card, padding: '14px 18px',
      boxShadow: strong ? `var(--lit), 0 0 0 1px color-mix(in srgb, var(${token}) 60%, transparent), 0 10px 26px -18px var(${token})` : card.boxShadow,
      background: strong ? `linear-gradient(90deg, ${soft(token, 9)}, var(--card) 45%)` : card.background,
    }}>
      <div class="grid items-center" style={{ gridTemplateColumns: '40px minmax(0, 1fr) 150px 150px', gap: '16px' }}>
        <span class="led slot" style={{ '--lc': `var(${token})` }}>{n}</span>
        <div class="flex flex-col min-w-0" style={{ gap: '6px' }}>
          <div class="flex items-center flex-wrap" style={{ gap: '10px' }}>
            {step.kind === 'orphan' && <Sticker token={CAN_GO} small>Orphaned</Sticker>}
            {step.kind === 'idle' && <Sticker token="--state-wait" small>Idle</Sticker>}
            <span style={{ fontSize: '16px', fontWeight: 600 }}>{title}</span>
          </div>
          <div style={{ fontSize: '13px', color: 'var(--ink-2)' }}>{detail}</div>
          {chips && <div class="flex flex-wrap items-center" style={{ gap: '5px' }}>{chips}</div>}
        </div>
        <div class="flex flex-col items-end" style={{ gap: '3px', textAlign: 'right' }}>
          <span style={{ fontSize: '11px', color: 'var(--ink-3)' }}>{figureLabel}</span>
          {figure}
          {figureNote && <span style={{ fontSize: '11.5px', color: 'var(--ink-3)' }}>{figureNote}</span>}
        </div>
        <div class="flex flex-col items-stretch">{action}</div>
      </div>
      {open && list.length > 0 && (
        <div class="flex flex-col" style={{ gap: '1px', margin: '12px 0 0 56px', padding: '6px 10px', borderRadius: 'var(--r-sm)', background: 'var(--well)', maxHeight: '320px', overflowY: 'auto' }}>
          {list.map(i => (
            <label key={i.id} class="flex items-center" style={{ gap: '10px', fontSize: '12.5px', padding: '4px 0', opacity: i.protected ? 0.65 : 1, cursor: i.protected ? 'default' : 'pointer' }}>
              <input type="checkbox" disabled={i.protected} checked={!i.protected && selection.has(i.id)} onChange={() => toggle(i.id)} style={{ accentColor: `var(${CAN_GO})` }} />
              <span class="mono truncate flex-1">{i.label}</span>
              {i.compose && <span style={muted}>from {i.compose}</span>}
              <span class="mono" style={{ ...muted, minWidth: '64px', textAlign: 'right' }}>{formatBytes(i.size)}</span>
              {step.kind === 'volumes' && (
                <button type="button" style={{ ...link, color: i.protected ? 'var(--green)' : 'var(--ink-2)', minWidth: '64px', textAlign: 'right' }} onClick={(e) => { e.preventDefault(); onProtect(i.id, !i.protected) }}>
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
  <div class="flex items-center" style={{ gap: '10px', fontSize: '12.5px', padding: '3px 0' }}>
    <span class="i-lucide-database shrink-0" style={{ width: '13px', height: '13px', color: 'var(--ink-3)' }} />
    <span class="mono truncate flex-1">{volume.name}</span>
    <span class="mono" style={muted}>{formatBytes(volume.size)}</span>
    <button type="button" style={{ ...link, color: volume.protected ? 'var(--green)' : 'var(--ink-2)', minWidth: '64px', textAlign: 'right' }} title={volume.protected ? 'Orky never removes it. Click to allow removing it.' : 'Never remove this volume'} onClick={() => onProtect(volume.name, !volume.protected)}>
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
  const token = stack.verdict === 'orphan' ? CAN_GO : stack.verdict === 'stopped' ? '--state-idle' : v.token
  return (
    <div style={{ borderRadius: 'var(--r-md)', background: 'var(--card)', boxShadow: stack.verdict === 'orphan' || stack.verdict === 'idle' ? `var(--lit), 0 0 0 1px color-mix(in srgb, var(${token}) 45%, transparent)` : 'var(--shadow-card)' }}>
      <div class="grid items-center" style={{ gridTemplateColumns: '18px 92px minmax(0, 1fr) 130px 96px auto', gap: '12px', padding: '11px 14px' }}>
        <button type="button" aria-expanded={open} aria-label={open ? 'Hide containers and volumes' : 'Show containers and volumes'} class="grid place-items-center cursor-pointer" style={{ border: 0, background: 'none', padding: 0, color: 'var(--ink-3)' }} onClick={() => setOpen(!open)}>
          <span class={open ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'} style={{ width: '14px', height: '14px' }} />
        </button>
        <span title={v.hint}><Sticker token={token} small>{v.label}</Sticker></span>
        <div class="flex flex-col min-w-0" style={{ gap: '2px' }}>
          <span class="mono truncate" style={{ fontSize: '13.5px', fontWeight: 500, color: 'var(--ink)' }} title={stack.name}>{stack.name}</span>
          <span class="truncate" style={muted}>
            {stack.session
              ? <button type="button" style={{ ...link, fontSize: '12px' }} onClick={() => onOpenSession(stack.session!.project, stack.session!.sessionDir)}>{stack.session.label}{stack.session.status === 'done' ? ' (closed)' : ''}</button>
              : 'no session'}
            {' · '}{stack.reason}
          </span>
        </div>
        <div class="flex flex-col" style={{ gap: '4px' }}>
          <Pips stack={stack} />
          <span class="mono" style={{ fontSize: '11px', color: 'var(--ink-3)' }}>{stack.running} / {stack.containers.length} running</span>
        </div>
        <div class="flex flex-col items-end" style={{ gap: '1px' }}>
          <span class="mono" style={{ fontSize: '13px', color: 'var(--ink)' }}>{formatBytes(stack.reclaimable)}</span>
          <span style={{ fontSize: '11px', color: 'var(--ink-3)' }}>held</span>
        </div>
        <div class="flex items-center justify-end" style={{ gap: '6px', minWidth: '86px' }}>
          {stack.running > 0 && <button type="button" class={stack.verdict === 'idle' ? 'infra-btn warm sm' : 'infra-btn sm'} onClick={() => onStop(stack)}>Stop</button>}
          {(stack.verdict === 'orphan' || stack.running === 0) && <button type="button" class={stack.verdict === 'orphan' ? 'infra-btn danger sm' : 'infra-btn sm'} onClick={() => onRemove(stackPlan(stack))}>Remove…</button>}
        </div>
      </div>
      {open && (
        <div class="grid" style={{ gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '4px 28px', padding: '4px 16px 14px 44px', borderTop: '1px solid var(--hair)' }}>
          <div class="flex flex-col" style={{ gap: '2px', paddingTop: '8px' }}>
            <span style={{ ...muted, paddingBottom: '2px' }}>Containers</span>
            {stack.containers.map(c => (
              <div key={c.id} class="flex items-center" style={{ gap: '8px', fontSize: '12.5px', padding: '2px 0' }}>
                <i style={{ width: '7px', height: '7px', borderRadius: '50%', background: c.state === 'running' ? 'var(--state-work)' : 'var(--led-dim)', flexShrink: 0 }} />
                <span class="mono truncate">{c.name}</span>
                <span class="mono truncate flex-1" style={{ ...muted, fontSize: '11.5px' }}>{c.image}</span>
                <span style={{ fontSize: '11.5px', color: 'var(--ink-3)' }}>{c.state}</span>
              </div>
            ))}
            {stack.folder && <span class="mono truncate" style={{ ...muted, fontSize: '11px', paddingTop: '4px' }} title={stack.folder}>{stack.folder}</span>}
          </div>
          <div class="flex flex-col" style={{ gap: '2px', paddingTop: '8px' }}>
            <span style={{ ...muted, paddingBottom: '2px' }}>Volumes</span>
            {stack.volumes.length === 0 && <span style={muted}>none</span>}
            {stack.volumes.map(v => <VolumeLine key={v.name} volume={v} onProtect={onProtect} />)}
          </div>
        </div>
      )}
    </div>
  )
}

const ProjectBlock: FunctionComponent<{ group: ProjectGroup; children: ComponentChildren }> = ({ group, children }) => (
  <section class="flex flex-col" style={{ gap: '8px' }}>
    <div class="flex items-center flex-wrap" style={{ gap: '10px', paddingLeft: '2px' }}>
      <i style={{ width: '4px', height: '20px', borderRadius: '2px', background: group.project ? projectHue(group.project) : 'var(--ink-4)' }} />
      <span style={{ fontFamily: 'var(--serif)', fontSize: '19px', fontWeight: 600, letterSpacing: '-0.015em' }}>{group.project ?? 'Outside projects'}</span>
      <span style={muted}>
        {group.stacks.length} {group.stacks.length === 1 ? 'stack' : 'stacks'}
        {group.project ? ` · ${group.openSessions ? `${group.openSessions} open ${group.openSessions === 1 ? 'session' : 'sessions'}` : 'no open session'}` : ' · started by hand or by tools'}
      </span>
      <span class="flex-1" />
      <span class="mono" style={{ fontSize: '12.5px', color: 'var(--ink-2)' }}>{formatBytes(group.held)} on disk</span>
      {group.canGo > 0 && <span class="mono" style={{ fontSize: '12.5px', color: `var(${CAN_GO})` }}>{formatBytes(group.canGo)} can go</span>}
    </div>
    {children}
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
      <div class="flex items-center justify-end" style={{ gap: '8px' }}>
        <ActionButton label="Cancel" variant="secondary" onClick={onCancel} />
        <ActionButton label={total > 0 ? `Remove · frees ${formatBytes(total)}` : 'Remove'} variant="destructive" loading={busy} onClick={() => onConfirm([...extra])} />
      </div>
    )}
  >
    {plan && (
      <div class="flex flex-col" style={{ gap: '12px' }}>
        {plan.warning && <p style={{ fontSize: '13px', color: 'var(--state-wait)' }}>{plan.warning}</p>}
        {/* the warning says what removal does to the sessions in it; the generic line would contradict it */}
        {!plan.warning && <p style={{ fontSize: '13px', color: 'var(--ink-2)' }}>
          {plan.optionalVolumes ? 'Containers come back with the next compose up. Volumes stay unless you tick them.' : 'This cannot be undone. Data in these volumes is lost.'}
        </p>}
        <div class="flex flex-col" style={{ gap: '3px', maxHeight: '300px', overflowY: 'auto', padding: '10px 12px', borderRadius: 'var(--r-sm)', background: 'var(--well)', boxShadow: 'inset 0 0 0 1px var(--hair)' }}>
          {plan.lines.map((l, i) => (
            <div key={i} class="flex items-center" style={{ gap: '10px', fontSize: '12.5px', opacity: l.kept ? 0.6 : 1 }}>
              <span class="mono truncate flex-1">{l.label}</span>
              {l.kept ? <span style={{ fontSize: '12px', color: 'var(--green)' }}>protected, kept</span> : l.size !== undefined && <span class="mono" style={muted}>{formatBytes(l.size)}</span>}
            </div>
          ))}
        </div>
        {plan.optionalVolumes && plan.optionalVolumes.length > 0 && (
          <div class="flex flex-col" style={{ gap: '4px' }}>
            <span style={{ fontSize: '12px', fontWeight: 500, color: 'var(--ink-3)' }}>Also remove these volumes? Their data is lost.</span>
            {plan.optionalVolumes.map(v => (
              <label key={v.name} class="flex items-center" style={{ gap: '10px', fontSize: '12.5px', cursor: 'pointer', padding: '3px 0' }}>
                <input type="checkbox" checked={extra.has(v.name)} onChange={() => toggle(v.name)} style={{ accentColor: `var(${CAN_GO})` }} />
                <span class="mono truncate flex-1">{v.name}</span>
                <span class="mono" style={{ ...muted, color: v.size >= 1024 ** 3 ? 'var(--state-wait)' : 'var(--ink-3)' }}>{formatBytes(v.size)}{v.size >= 1024 ** 3 ? ' of data' : ''}</span>
              </label>
            ))}
          </div>
        )}
        {total > 0 && (
          <div class="flex items-center justify-between" style={{ padding: '10px 12px', borderRadius: 'var(--r-sm)', background: soft(CAN_GO, 10), boxShadow: `inset 0 0 0 1px ${soft(CAN_GO, 35)}` }}>
            <span style={{ fontSize: '13px', color: 'var(--ink-2)' }}>Frees on the {runtime} disk</span>
            <span class="led" style={{ '--lc': `var(${CAN_GO})` }}>{formatBytes(total)}</span>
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
    <div class="flex flex-col w-full" style={{ padding: '26px 40px 48px', gap: '24px', maxWidth: '1220px' }}>
      <style>{`
        .infra-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;height:34px;padding:0 14px;border-radius:9px;font:500 12.5px/1 var(--font);background:var(--card-2);box-shadow:0 0 0 1px var(--hair-2);color:var(--ink);white-space:nowrap;border:0;cursor:pointer;transition:background .15s var(--ease),transform .15s var(--ease)}
        .infra-btn:hover{background:color-mix(in srgb,var(--card-2) 80%,var(--ink) 6%)}
        .infra-btn:active{transform:translateY(1px)}
        .infra-btn.sm{height:28px;padding:0 10px;font-size:12px}
        .infra-btn.warm{background:var(--state-wait);color:var(--on-state);font-weight:600;box-shadow:0 2px 0 color-mix(in srgb,var(--state-wait) 50%,#000),0 6px 16px -8px var(--state-wait)}
        .infra-btn.danger{background:var(--red-fill);color:#fff;font-weight:600;box-shadow:0 2px 0 color-mix(in srgb,var(--red-fill) 50%,#000),0 6px 16px -8px var(--red-fill)}
        .infra-btn[disabled]{opacity:.45;cursor:default}
      `}</style>

      <div class="flex items-center flex-wrap" style={{ gap: '10px', fontSize: '12.5px', color: 'var(--ink-3)' }}>
        <span class="inline-flex items-center" style={{ gap: '8px', height: '26px', padding: '0 10px 0 8px', borderRadius: '99px', background: 'var(--card)', boxShadow: 'var(--lit), 0 0 0 1px var(--ring)', color: 'var(--ink)', fontWeight: 500 }}>
          <i style={{ width: '8px', height: '8px', borderRadius: '50%', background: status?.reachable ? 'var(--state-work)' : 'var(--state-err)' }} />
          {runtime}
        </span>
        {status?.socket && <span class="mono" style={{ fontSize: '11.5px' }}>{status.socket.replace(/^\/Users\/[^/]+/, '~')}</span>}
        {report && <span>· {report.totals.running}/{report.totals.containers} containers up · {report.stacks.length} stacks · {report.totals.images} images · {report.totals.volumes} volumes</span>}
        <span class="flex-1" />
        <button type="button" class="infra-btn sm" onClick={refresh}><span class="i-lucide-refresh-cw" style={{ width: '13px', height: '13px' }} />Refresh</button>
      </div>

      {status?.cli && !status.cli.matches && (
        <div class="flex items-center flex-wrap" style={{ gap: '10px 14px', padding: '12px 16px', borderRadius: 'var(--r-md)', background: soft('--state-wait', 12), boxShadow: `inset 0 0 0 1px ${soft('--state-wait', 45)}` }}>
          <span class="i-lucide-alert-triangle" style={{ width: '16px', height: '16px', color: 'var(--state-wait)', flexShrink: 0 }} />
          <span class="flex-1" style={{ fontSize: '13px', color: 'var(--ink)', minWidth: '240px' }}>
            The <code>docker</code> command on this Mac points to <b>{status.cli.current}</b>, not {runtime}. Orky's sessions still use {runtime}, but anything typed in another terminal goes to {status.cli.current}.
          </span>
          {status.cli.fixable && (
            <button type="button" class="infra-btn warm sm" onClick={async () => {
              try { const r = await postJson<{ context: string }>('/api/infra/use-context', {}); showToast(`docker now points to ${r.context}`, 'success') } catch (err) { showToast(errorText(err), 'error') }
              await refresh()
            }}>Use {runtime}</button>
          )}
        </div>
      )}

      {!status && <p style={muted}>Reading Docker…</p>}

      {status && !status.reachable && (
        <div class="flex flex-col" style={{ gap: '10px' }}>
          <h1 style={{ fontFamily: 'var(--serif)', fontSize: '40px', fontWeight: 600, letterSpacing: '-0.03em', lineHeight: 1.05 }}>{runtime} is not reachable.</h1>
          <p style={{ ...note, background: soft('--red') }}>
            {status.error}{status.socket ? <> (socket <code>{status.socket}</code>)</> : null}. With Kiri, run <code>kiri start</code>.
          </p>
        </div>
      )}

      {head && (
        <h1 style={{ fontFamily: 'var(--serif)', fontSize: '44px', fontWeight: 600, letterSpacing: '-0.035em', lineHeight: 1.04, maxWidth: '920px' }}>
          {head.lead}{head.amount && <> <span style={{ color: `var(${CAN_GO})` }}>{head.amount}</span>.</>}
        </h1>
      )}

      {status && report && <ReclaimPanel status={status} report={report} />}

      {report && steps.length > 0 && (
        <section class="flex flex-col" style={{ gap: '10px' }}>
          <div class="flex items-baseline flex-wrap" style={{ gap: '12px' }}>
            <h2 style={sectionTitle}>Do these, in order</h2>
            <span style={muted}>Each one says what goes before it goes</span>
            <span class="flex-1" />
            {orphans && orphans.containers.length > 1 && <button type="button" class="infra-btn sm" onClick={() => setPlan(orphans)}>Remove all orphans · {formatBytes(orphans.size)}</button>}
          </div>
          {steps.map((step, i) => (
            <StepRow key={step.kind === 'orphan' || step.kind === 'idle' ? step.stack.key : step.kind} n={i + 1} step={step} report={report}
              onStop={askStop} onRemove={setPlan} onPrune={pruneCache} onProtect={protect} onOpenSession={onOpenSession} />
          ))}
        </section>
      )}

      {report && report.stacks.length === 0 && (
        <EmptyState icon="i-lucide-container" title="No containers" description={`Nothing runs on ${runtime} yet. Stacks your sessions start show up here.`} />
      )}

      {report && groups.length > 0 && (
        <section class="flex flex-col" style={{ gap: '18px' }}>
          <div class="flex items-baseline flex-wrap" style={{ gap: '12px' }}>
            <h2 style={sectionTitle}>By project</h2>
            <span style={muted}>Compose stacks matched to CW sessions</span>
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
          <div class="flex items-center justify-end" style={{ gap: '8px' }}>
            <ActionButton label="Cancel" variant="secondary" onClick={() => setStopAsk(null)} />
            <ActionButton label="Stop anyway" variant="destructive" onClick={() => { if (stopAsk) void stop(stopAsk) }} />
          </div>
        )}
      >
        {stopAsk && <p style={{ fontSize: '13px', color: 'var(--ink-2)', lineHeight: 1.5 }}>{heldWarning(stopAsk, 'stop')}</p>}
      </Modal>
    </div>
  )
}
