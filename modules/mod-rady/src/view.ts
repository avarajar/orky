// Rady's page: one board, Waiting on you → Half done → In QA → Ready to close, plus a paused lane
import { h, type ComponentChildren } from 'preact'
import { useEffect, useMemo, useState } from 'preact/hooks'
import { definePanel, type PanelClient, type PanelProps } from '@forge-dev/sdk'
import { REVIEW_CAP, useRady } from './load'
import {
  actionsFor, ago, closeRisk, dur, hueVar, mainAction, median, plain, stageOf, summarize, ts, weight, why,
  type ActionKind, type Answer, type Column, type Item, type ProjectSummary, type Session,
} from './rules'
import { COLUMN_COLOR, Dots, Icon, S } from './ui'

const PERIOD_DAYS = 14

const COLUMNS: { key: Exclude<Column, 'parked'>; name: string; hint: string; verb: string | null }[] = [
  { key: 'waiting', name: 'Waiting on you', hint: 'someone needs something from you', verb: 'Respond' },
  { key: 'halfDone', name: 'Half done', hint: 'started, then left', verb: 'Continue' },
  { key: 'qa', name: 'In QA', hint: 'nothing to do: waiting for approval', verb: null },
  { key: 'ready', name: 'Ready to close', hint: 'the work is merged', verb: 'Close' },
]
const COLUMN_NAME: Record<Column, string> = { waiting: 'Waiting on you', halfDone: 'Half done', qa: 'In QA', ready: 'Ready to close', parked: 'Paused' }
const VERB: Record<ActionKind, string> = { respond: 'Respond', continue: 'Continue', snooze: 'Snooze', pause: 'Paused on purpose', reactivate: 'Reactivate', close: 'Close', discard: 'Discard' }

const titleOfItem = (s: Session) => s.subtitle || s.title
const primarySm = { ...S.btn, fontWeight: 600, background: 'var(--btn-b)', color: 'var(--btn-ink)' }

interface Tile { key: string; name: string; color: string; count: number; urgent: boolean; segs: { n: number; color: string }[]; line: string }

function ProjectTiles({ tiles, quiet, filter, setFilter }: { tiles: Tile[]; quiet: Tile[]; filter: string; setFilter: (k: string) => void }) {
  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
    h('div', { role: 'group', 'aria-label': 'Projects', style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: '8px' } },
      tiles.map(t => {
        const on = filter === t.key
        return h('button', { type: 'button', key: t.key, 'aria-pressed': on, onClick: () => setFilter(t.key), style: { display: 'flex', flexDirection: 'column', gap: '8px', padding: '12px 14px', borderRadius: '14px', cursor: 'pointer', textAlign: 'left', font: 'inherit', color: 'var(--ink)', border: 0, background: 'var(--raise)', boxShadow: on ? '0 0 0 2px var(--focus)' : 'var(--sh-back)' } },
          h('span', { style: { display: 'flex', alignItems: 'center', gap: '6px' } },
            h('span', { 'aria-hidden': 'true', style: { flexShrink: 0, width: '8px', height: '8px', borderRadius: '50%', background: t.color } }),
            h('span', { style: { fontWeight: 600, fontSize: '14px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } }, t.name),
            h('span', { style: { flex: 1 } }),
            h('span', { style: { ...S.num, fontSize: '17px', color: t.urgent ? 'var(--state-perm)' : t.count ? 'var(--ink)' : 'var(--ink-3)' } }, t.count)),
          h('span', { 'aria-hidden': 'true', style: { display: 'flex', gap: '2px', height: '6px', borderRadius: '3px', overflow: 'hidden', background: 'var(--fill-2)' } },
            t.segs.length ? t.segs.map((sg, i) => h('span', { key: i, style: { flex: sg.n, background: sg.color } })) : null),
          h('span', { style: { fontSize: '12px', lineHeight: '15px', color: t.urgent ? 'var(--orange-ink)' : 'var(--ink-3)' } }, t.line))
      })),
    quiet.length > 0 && h('div', { style: { ...S.meta, display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' } },
      h('span', null, `Nothing pending (${quiet.length}):`),
      quiet.map(t => h('button', { type: 'button', key: t.key, onClick: () => setFilter(t.key), style: S.link }, t.name))))
}

interface CardProps { item: Item; rank?: number; isTop: boolean; selected: boolean; menuOpen: boolean; now: number; onPick: () => void; onMenu: () => void; onAction: (k: ActionKind) => void }

function Card({ item, rank, isTop, selected, menuOpen, now, onPick, onMenu, onAction }: CardProps) {
  const { s } = item
  const main = mainAction(item)
  const title = titleOfItem(s)
  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px', padding: '12px 14px', borderRadius: '14px', background: 'var(--raise)', boxShadow: selected ? '0 0 0 2px var(--focus)' : 'var(--sh-back)' } },
      h('button', { type: 'button', 'aria-pressed': selected, onClick: onPick, style: { background: 'none', border: 0, padding: 0, color: 'inherit', font: 'inherit', textAlign: 'left', cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: '3px' } },
      h('span', { style: { display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--ink-3)' } },
        rank != null && h('span', { style: S.num }, rank),
        h('span', { 'aria-hidden': 'true', style: { width: '7px', height: '7px', borderRadius: '50%', background: hueVar(s.project) } }),
        h('span', null, s.project),
        isTop && h('span', { style: { padding: '0 6px', borderRadius: '6px', fontSize: '12px', fontWeight: 500, color: 'var(--blue-ink)', background: 'color-mix(in oklab, var(--blue) 15%, transparent)' } }, 'First')),
      h('span', { style: { fontSize: '13px', lineHeight: '18px', fontWeight: 600, color: 'var(--ink)' } }, title),
      h('span', { style: { fontSize: '12px', lineHeight: '16px', color: COLUMN_COLOR[item.col] } }, plain(item, now))),
    h('div', { style: { display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' } },
      s.ticket && s.ticket !== title && h('span', { style: { ...S.mono, fontSize: '12px', color: 'var(--ink-3)' } }, s.ticket),
      h('span', { style: { fontSize: '12px', color: 'var(--ink-3)' } }, ago(item.blocks[0]?.since ?? ts(s.last_opened), now)),
      h('span', { style: { flex: 1 } }),
      main && h('button', { type: 'button', style: isTop ? primarySm : S.btn, onClick: () => onAction(main) }, VERB[main]),
      main !== 'close' && h('button', { type: 'button', style: { ...S.btn, color: 'var(--green)' }, onClick: () => onAction('close') }, 'Close'),
      h('button', { type: 'button', 'aria-label': 'More actions', 'aria-expanded': menuOpen, onClick: onMenu, style: { ...S.btn, width: '28px', height: '26px', padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: menuOpen ? 'var(--fill-2)' : 'var(--fill)' } }, h(Dots, null))),
    menuOpen && h('div', { role: 'menu', style: { display: 'flex', flexDirection: 'column', gap: '2px', padding: '4px', borderRadius: '10px', background: 'var(--fill)' } },
      actionsFor(item, main).filter(a => a.kind !== 'close').map(a => h('button', { type: 'button', role: 'menuitem', key: a.kind, onClick: () => onAction(a.kind), style: { cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: '1px', textAlign: 'left', padding: '6px 8px', borderRadius: '8px', border: 0, background: 'transparent', font: 'inherit' } },
        h('span', { style: { fontSize: '12px', fontWeight: 600, color: a.kind === 'discard' ? 'var(--red-ink)' : 'var(--ink)' } }, a.label),
        h('span', { style: { fontSize: '12px', lineHeight: '14px', color: 'var(--ink-3)' } }, a.hint)))))
}

async function closeSession(s: Session) {
  const res = await fetch('/api/cw/done', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project: s.project, task: s.task || s.pr, type: s.type, sessionDir: s.sessionDir }) })
  const body = await res.json().catch(() => ({})) as { ok?: boolean; error?: string }
  if (!res.ok || body.ok === false) throw new Error(body.error || `CW answered ${res.status}`)
}

type Undo = { project: string; sessionDir: string } | null

interface PanelArgs { item: Item; mode: ActionKind | null; setMode: (m: ActionKind | null) => void; forge: PanelClient; answers: Record<string, Answer>; now: number; toast: (text: string, undo: Undo) => void; onDone: () => void; onClose: () => void }

function Panel({ item, mode, setMode, forge, answers, now, toast, onDone, onClose }: PanelArgs) {
  const { s } = item
  const main = mainAction(item)
  const [answer, setAnswer] = useState<Answer | null>(answers[s.key] ?? null)
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [note, setNote] = useState('')
  const [tech, setTech] = useState(false)
  useEffect(() => { if (mode === 'continue') setText(answer?.next || 'Pick this task up: check where it left off and carry on with what is missing.') }, [mode])
  const r = s.review
  const stage = stageOf(s)
  const title = titleOfItem(s)
  const risk = closeRisk(s)
  const box = { display: 'flex', flexDirection: 'column', gap: '8px', padding: '12px 14px', borderRadius: '12px', background: 'var(--fill)' } as const
  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label); setErr(null)
    try { await fn() } catch (e) { setErr(e instanceof Error ? e.message : String(e)) } finally { setBusy(null) }
  }
  const ref = { project: s.project, sessionDir: s.sessionDir }
  const decide = (kind: string, extra: Record<string, unknown>, msg: string) => run(kind, async () => {
    await forge.route('/decide', { method: 'POST', body: { ...ref, kind, title, ...extra } })
    toast(msg, kind === 'clear' ? null : ref); onDone(); onClose()
  })
  const explain = () => run('explain', async () => {
    const pr = r?.pr.status === 'found' ? `#${r.pr.number} ${r.pr.state}` : stage ? stage.label : 'no PR'
    setAnswer(await forge.route<Answer>('/explain', { method: 'POST', body: { ...ref, pr, why: plain(item, now) } }))
  })
  const open = () => forge.openSession(s.project, s.sessionDir)
  const pick = (k: ActionKind) => (k === 'respond' ? open() : setMode(k))
  const row = (...children: ComponentChildren[]) => h('div', { style: { display: 'flex', gap: '6px', justifyContent: 'flex-end' } }, ...children)

  return h('aside', { 'aria-label': 'Session details', style: { flex: '1 1 340px', maxWidth: '100%', minWidth: 0, alignSelf: 'flex-start', position: 'sticky', top: '64px', display: 'flex', flexDirection: 'column', gap: '14px', padding: '16px 18px', ...S.card } },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '12px', color: 'var(--ink-2)' } },
      h('span', { 'aria-hidden': 'true', style: { width: '8px', height: '8px', borderRadius: '50%', background: hueVar(s.project) } }),
      h('span', null, s.project),
      s.ticket && h('span', { style: { ...S.mono, fontSize: '12px', padding: '2px 8px', borderRadius: '6px', background: 'var(--fill)', color: 'var(--ink-2)' } }, s.ticket),
      h('span', { style: { flex: 1 } }),
      h('span', { style: { padding: '2px 8px', borderRadius: '6px', fontSize: '12px', fontWeight: 500, color: `color-mix(in oklab, ${COLUMN_COLOR[item.col]} 82%, var(--ink))`, background: `color-mix(in oklab, ${COLUMN_COLOR[item.col]} 15%, transparent)` } }, COLUMN_NAME[item.col]),
      h('button', { type: 'button', 'aria-label': 'Close details', onClick: onClose, style: { ...S.btn, width: '28px', height: '28px', padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' } }, h(Icon, { d: 'M6 6l12 12M18 6L6 18', size: 12 }))),
    h('h3', { style: { margin: 0, fontWeight: 600, fontSize: '20px', lineHeight: '26px' } }, title),
    h('div', { style: box },
      h('span', { style: { fontSize: '12px', fontWeight: 600, color: 'var(--purple-ink)' } }, 'Rady says'),
      h('span', null, `${plain(item, now)}. ${why(item, now)}`)),
    h('button', { type: 'button', 'aria-expanded': tech, onClick: () => setTech(!tech), style: { alignSelf: 'flex-start', background: 'none', border: 0, padding: 0, cursor: 'pointer', color: 'var(--ink-3)', fontSize: '12px', display: 'flex', alignItems: 'center', gap: '6px' } }, h(Icon, { d: tech ? 'M6 9l6 6 6-6' : 'M9 6l6 6-6 6', size: 12 }), 'Branch and PR'),
    tech && h('div', { style: { ...S.mono, fontSize: '12px', lineHeight: '18px', color: 'var(--ink-2)', padding: '8px 10px', borderRadius: '10px', background: 'var(--fill)', overflowWrap: 'anywhere', display: 'flex', flexDirection: 'column' } },
      h('span', null, `branch ${r?.branch || 'unknown'}`),
      r && h('span', null, `${r.commits ?? 0} commits · ${r.diff ? `+${r.diff.insertions} −${r.diff.deletions}` : 'no diff'} · ${r.uncommitted} uncommitted files`),
      r?.pr.status === 'found' && h('a', { href: r.pr.url, target: '_blank', rel: 'noreferrer' }, `PR #${r.pr.number} · ${r.pr.state.toLowerCase()}`),
      (s.related ?? []).map(p => h('a', { key: p.number, href: p.url, target: '_blank', rel: 'noreferrer' }, `#${p.number} → ${p.baseRefName} · ${p.state.toLowerCase()}`))),

    h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
      h('button', { type: 'button', onClick: explain, disabled: !!busy, style: { ...S.btn, alignSelf: 'flex-start', padding: '6px 12px', color: 'var(--purple-ink)' } }, busy === 'explain' ? 'Rady is reading, a few seconds' : answer ? 'Ask again' : 'Where did it leave off?'),
      answer && h('dl', { style: { ...box, margin: 0, display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '6px 12px' } },
        h('dt', { style: { color: 'var(--green)', fontSize: '12px' } }, 'Done'), h('dd', { style: { margin: 0 } }, answer.done),
        answer.missing && h('dt', { style: { color: 'var(--state-wait)', fontSize: '12px' } }, 'Missing'), answer.missing && h('dd', { style: { margin: 0 } }, answer.missing),
        answer.recommendation && h('dt', { style: { color: 'var(--purple-ink)', fontSize: '12px' } }, 'Suggests'), answer.recommendation && h('dd', { style: { margin: 0, color: 'var(--purple-ink)', fontWeight: 600 } }, `${answer.recommendation}${answer.why ? ` · ${answer.why}` : ''}`),
        answer.next && h('dt', { style: { color: 'var(--blue-ink)', fontSize: '12px' } }, 'Next'), answer.next && h('dd', { style: { margin: 0 } }, answer.next),
        h('dd', { style: { gridColumn: '1 / -1', margin: 0, ...S.meta } }, `read ${ago(answer.at, now)} ago`))),

    h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px', paddingTop: '14px', borderTop: '.5px solid var(--hair)' } },
      h('span', { style: { fontSize: '12px', color: 'var(--ink-3)' } }, 'Decide · any action, from any column'),
      main && h('button', { type: 'button', onClick: () => pick(main), style: S.primary }, VERB[main]),
      h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
        actionsFor(item, main).map(a => h('button', { type: 'button', key: a.kind, title: a.hint, onClick: () => pick(a.kind), style: { ...S.btn, background: mode === a.kind ? 'var(--fill-2)' : 'var(--fill)', color: a.kind === 'close' ? 'var(--green)' : a.kind === 'discard' ? 'var(--red-ink)' : 'var(--ink)' } }, a.label)))),

    err && h('div', { style: { fontSize: '12px', color: 'var(--red-ink)' } }, err),

    mode === 'continue' && h('div', { style: box },
      h('label', { for: `continue-${s.key}`, style: S.meta }, 'A message for the agent. It is sent only when you press Send.'),
      h('textarea', { id: `continue-${s.key}`, rows: 3, value: text, onInput: (e: Event) => setText((e.currentTarget as HTMLTextAreaElement).value), style: { ...S.field, resize: 'vertical' } }),
      row(
        h('button', { type: 'button', style: S.btn, onClick: () => { open(); setMode(null) } }, 'Just open'),
        h('button', { type: 'button', style: S.primary, disabled: !!busy || !text.trim(), onClick: () => run('continue', async () => {
          await forge.route('/continue', { method: 'POST', body: { ...ref, text } })
          open(); setMode(null)
        }) }, busy === 'continue' ? 'Sending' : 'Send and open'))),
    mode === 'snooze' && h('div', { style: { ...box, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' } },
      h('span', { style: S.meta }, 'Bring it back in'),
      ([[1, '1 day'], [3, '3 days'], [7, '1 week'], [14, '2 weeks']] as const).map(([d, l]) => h('button', { type: 'button', key: d, style: S.btn, disabled: !!busy, onClick: () => decide('snooze', { days: d }, `${title}: back in ${l}.`) }, l))),
    (mode === 'pause' || mode === 'discard') && h('div', { style: box },
      h('label', { for: `note-${s.key}`, style: S.meta }, mode === 'pause' ? 'Why pause it? (optional)' : 'Why discard it? (optional, kept in the log)'),
      h('input', { id: `note-${s.key}`, value: note, onInput: (e: Event) => setNote((e.currentTarget as HTMLInputElement).value), style: S.field }),
      mode === 'discard' && risk.length > 0 && h('span', { style: { fontSize: '12px', color: 'var(--state-wait)' } }, `Careful: ${risk.join(', ')}.`),
      row(
        h('button', { type: 'button', style: S.btn, onClick: () => setMode(null) }, 'Cancel'),
        mode === 'pause'
          ? h('button', { type: 'button', style: S.primary, disabled: !!busy, onClick: () => decide('paused', { note }, `${title}: paused.`) }, 'Pause')
          : h('button', { type: 'button', style: S.danger, disabled: !!busy, onClick: () => run('discard', async () => {
              await closeSession(s)
              await forge.route('/decide', { method: 'POST', body: { ...ref, kind: 'discarded', title, note } })
              toast(`${title}: discarded and closed.`, null); onDone(); onClose()
            }) }, busy === 'discard' ? 'Closing' : 'Discard and close the session'))),
    mode === 'close' && h('div', { style: box },
      h('span', null, risk.length ? `Before closing: ${risk.join(', ')}. Closing runs cw --done.` : 'Closes the session with cw --done. What is pushed stays safe.'),
      row(
        h('button', { type: 'button', style: S.btn, onClick: () => setMode(null) }, 'Cancel'),
        h('button', { type: 'button', style: risk.length ? S.danger : S.primary, disabled: !!busy, onClick: () => run('close', async () => {
          await closeSession(s); toast(`${title}: session closed.`, null); onDone(); onClose()
        }) }, busy === 'close' ? 'Closing' : 'Yes, close the session'))),
    mode === 'reactivate' && h('div', { style: box },
      h('span', null, 'Goes back to the column it belongs in.'),
      h('button', { type: 'button', style: S.primary, disabled: !!busy, onClick: () => decide('clear', {}, `${title}: back on the board.`) }, 'Reactivate')))
}

function History({ projects, filter, now }: { projects: ProjectSummary[]; filter: string; now: number }) {
  const ps = projects.filter(p => filter === 'all' || p.name === filter)
  const closed = ps.flatMap(p => p.closed).sort((a, b) => ts(b.closed) - ts(a.closed))
  const notes = ps.flatMap(p => p.notes.map(n => ({ ...n, project: p.name }))).sort((a, b) => b.date - a.date)
  const kpi = (n: string | number, label: string, color: string) => h('div', { style: { ...S.card, display: 'flex', alignItems: 'baseline', gap: '10px', padding: '16px 20px' } }, h('span', { style: { ...S.num, fontSize: '26px', color } }, n), h('span', { style: { color: 'var(--ink-2)' } }, label))
  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: '16px' } },
    h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '10px' } },
      kpi(closed.length, `closed in ${PERIOD_DAYS} days`, 'var(--green)'),
      kpi(dur(median(closed.map(s => ts(s.closed) - ts(s.created)))), 'start to close, median', 'var(--blue)')),
    h('section', { style: { ...S.card, padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '6px' } },
      h('h2', { style: S.h2 }, 'Closed'),
      closed.length ? closed.map(s => h('div', { key: s.key, style: { display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 0', flexWrap: 'wrap' } },
        h('span', { 'aria-hidden': 'true', style: { width: '8px', height: '8px', borderRadius: '50%', background: hueVar(s.project) } }),
        h('span', { style: { flex: 1, minWidth: '180px' } }, titleOfItem(s)),
        s.ticket && h('span', { style: { ...S.mono, fontSize: '12px', color: 'var(--ink-3)' } }, s.ticket),
        h('span', { style: S.meta }, s.project),
        h('span', { style: { ...S.mono, fontSize: '12px', color: 'var(--green)' } }, dur(ts(s.closed) - ts(s.created)))))
        : h('span', { style: S.meta }, `Nothing closed in ${PERIOD_DAYS} days.`)),
    h('section', { style: { ...S.card, padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '6px' } },
      h('h2', { style: S.h2 }, 'Log'),
      notes.length ? notes.map((n, i) => h('span', { key: i, style: { color: 'var(--ink-2)' } }, `${n.project} · ${n.title} `, h('span', { style: S.meta }, `· ${n.meta} · ${ago(n.date, now)} ago`)))
        : h('span', { style: S.meta }, 'Your discards and their reasons show up here, with the notes from Kioku project brains.')))
}

const SEGMENTS: [Column, string, string, string][] = [
  ['waiting', COLUMN_COLOR.waiting, 'waiting on you', 'waiting on you'],
  ['halfDone', COLUMN_COLOR.halfDone, 'half done', 'half done'],
  ['qa', COLUMN_COLOR.qa, 'in QA', 'in QA'],
  ['ready', COLUMN_COLOR.ready, 'ready to close', 'ready to close'],
]

function tileFor(items: Item[], key: string, name: string, color: string): Tile {
  const mine = items.filter(it => key === 'all' || it.s.project === key)
  const per = SEGMENTS.map(([col, c, one, many]) => ({ n: mine.filter(it => it.col === col).length, color: c, one, many }))
  const count = per.reduce((n, x) => n + x.n, 0)
  const line = per.filter(x => x.n).slice(0, 2).map(x => `${x.n} ${x.n === 1 ? x.one : x.many}`).join(' · ')
  return { key, name, color, count, urgent: per[0].n > 0, segs: per.filter(x => x.n).map(x => ({ n: x.n, color: x.color })), line: line || 'nothing pending' }
}

function View({ forge }: PanelProps) {
  const { data, error, busy, reload } = useRady()
  const [filter, setFilter] = useState('all')
  const [sel, setSel] = useState<string | null>(null)
  const [mode, setMode] = useState<ActionKind | null>(null)
  const [menu, setMenu] = useState<string | null>(null)
  const [tab, setTab] = useState<'now' | 'history'>('now')
  const [note, setNote] = useState<{ text: string; undo: Undo } | null>(null)
  const [diag, setDiag] = useState(false)
  const now = Date.now()
  const projects = useMemo(() => (data ? summarize(data, PERIOD_DAYS, Date.now()) : []), [data])
  const items = useMemo(() => projects.flatMap(p => p.items), [projects])
  const shown = items.filter(it => filter === 'all' || it.s.project === filter)
  // one order for the rank numbers and for each column: heaviest first, then the one still the longest
  const byUrgency = (a: Item, b: Item) => weight(b, now) - weight(a, now) || ts(a.s.last_opened) - ts(b.s.last_opened)
  const ranked = shown.filter(it => it.col !== 'qa' && it.col !== 'parked').sort(byUrgency)
  const rankOf = new Map(ranked.map((it, i) => [it.s.key, i + 1]))
  const top = ranked[0]?.s.key
  const selItem = sel ? items.find(it => it.s.key === sel) ?? null : null
  const running = projects.filter(p => filter === 'all' || p.name === filter).reduce((n, p) => n + p.running.length, 0)
  const projectTiles = projects.map(p => tileFor(items, p.name, p.name, hueVar(p.name)))
  const tiles = [tileFor(items, 'all', 'All', 'var(--ink)'), ...projectTiles.filter(t => t.count || t.key === filter)]
  const quiet = projectTiles.filter(t => !t.count && t.key !== filter)

  const toast = (text: string, undo: Undo) => {
    setNote({ text, undo })
    setTimeout(() => setNote(n => (n && n.text === text ? null : n)), 8000)
  }
  const act = (item: Item, kind: ActionKind) => {
    setMenu(null)
    if (kind === 'respond') { forge.openSession(item.s.project, item.s.sessionDir); return }
    setSel(item.s.key); setMode(kind)
  }
  const undo = async () => {
    if (!note?.undo) return
    await forge.route('/decide', { method: 'POST', body: { ...note.undo, kind: 'clear' } })
    setNote(null); void reload()
  }
  const tabBtn = (k: 'now' | 'history', label: string) => h('button', { type: 'button', role: 'tab', 'aria-selected': tab === k, onClick: () => setTab(k), style: { border: 0, cursor: 'pointer', padding: '5px 13px', borderRadius: '14px', font: 'inherit', fontSize: '13px', fontWeight: 500, background: tab === k ? 'var(--seg-on)' : 'transparent', boxShadow: tab === k ? '0 1px 3px rgba(0,0,0,.2)' : 'none', color: tab === k ? 'var(--ink)' : 'var(--ink-2)' } }, label)

  return h('div', { style: { padding: '18px 22px 28px', display: 'flex', flexDirection: 'column', gap: '16px', maxWidth: '1400px', margin: '0 auto', color: 'var(--ink)', fontSize: 'var(--fs-body)' } },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' } },
      h('span', { style: { color: 'var(--ink-2)', fontSize: '14px' } }, 'Your projects at a glance'),
      h('span', { style: { flex: 1 } }),
      h('div', { role: 'tablist', 'aria-label': 'View', style: { display: 'flex', padding: '2px', borderRadius: '16px', background: 'var(--fill)' } }, tabBtn('now', 'Now'), tabBtn('history', 'History'))),
    error && h('div', { style: { color: 'var(--red-ink)' } }, error),
    !data && !error && h('div', { style: S.meta }, 'Rady is reading sessions, PRs and Kioku'),
    data && h(ProjectTiles, { tiles, quiet, filter, setFilter: (k: string) => { setFilter(k); setMenu(null) } }),
    data && tab === 'history' && h(History, { projects, filter, now }),
    data && tab === 'now' && h('div', { style: { display: 'flex', gap: '16px', flexWrap: 'wrap', alignItems: 'flex-start' } },
      h('div', { style: { flex: '999 1 560px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: '12px' } },
        h('div', { style: { ...S.meta, display: 'flex', alignItems: 'center', gap: '8px' } }, h(Icon, { d: 'M4 12h14M13 6l6 6-6 6' }), 'Each session lives in one column. Pick a card to see what happened and decide.'),
        h('div', { style: { display: 'grid', gridTemplateColumns: `repeat(auto-fit, minmax(${selItem ? 190 : 220}px, 1fr))`, gap: '10px' } },
          COLUMNS.map(c => {
            const list = shown.filter(it => it.col === c.key).sort(byUrgency)
            return h('section', { key: c.key, 'aria-label': c.name, style: { display: 'flex', flexDirection: 'column', gap: '8px', padding: '12px 8px 8px', borderRadius: 'var(--r-lg)', background: 'var(--fill)', minHeight: '240px' } },
              h('div', { style: { display: 'flex', flexDirection: 'column', gap: '2px', padding: '0 6px 4px' } },
                h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
                  h('span', { 'aria-hidden': 'true', style: { width: '8px', height: '8px', borderRadius: '50%', background: COLUMN_COLOR[c.key] } }),
                  h('h2', { style: S.h2 }, c.name),
                  h('span', { style: { flex: 1 } }),
                  h('span', { style: { ...S.num, fontSize: '15px', color: 'var(--ink-2)' } }, list.length)),
                h('span', { style: { fontSize: '12px', color: 'var(--ink-3)' } }, c.hint)),
              list.length
                ? list.map(it => h(Card, {
                    key: it.s.key, item: it, now, rank: rankOf.get(it.s.key), isTop: it.s.key === top, selected: it.s.key === sel, menuOpen: menu === it.s.key,
                    onPick: () => { setSel(sel === it.s.key ? null : it.s.key); setMode(null); setMenu(null) },
                    onMenu: () => setMenu(menu === it.s.key ? null : it.s.key),
                    onAction: (kind: ActionKind) => act(it, kind),
                  }))
                : h('div', { style: { padding: '18px 8px', textAlign: 'center', color: 'var(--ink-3)', fontSize: '13px' } }, 'Nothing here'))
          })),
        h('section', { 'aria-label': 'Paused', style: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', padding: '10px 16px', borderRadius: 'var(--r-lg)', background: 'var(--fill)' } },
          h('span', { style: { display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 600, color: 'var(--ink-2)' } }, h(Icon, { d: 'M9 6v12M15 6v12' }), 'Paused'),
          h('span', { style: { fontSize: '12px', color: 'var(--ink-3)' } }, 'out of the flow until you pick it up'),
          shown.filter(it => it.col === 'parked').map(it => h('button', { type: 'button', key: it.s.key, onClick: () => { setSel(it.s.key); setMode(null) }, style: { display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', padding: '4px 10px', borderRadius: '10px', background: sel === it.s.key ? 'var(--fill-2)' : 'var(--raise)', border: 0, color: 'var(--ink)', font: 'inherit', fontSize: '12px' } },
            h('span', { 'aria-hidden': 'true', style: { width: '8px', height: '8px', borderRadius: '50%', background: hueVar(it.s.project) } }), titleOfItem(it.s), h('span', { style: { color: 'var(--ink-3)' } }, plain(it, now)))),
          !shown.some(it => it.col === 'parked') && h('span', { style: { fontSize: '12px', color: 'var(--ink-3)' } }, 'Nothing paused')),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: 'var(--ink-3)', padding: '0 4px' } },
          h('span', { style: { width: '8px', height: '8px', borderRadius: '99px', background: 'var(--green)' } }),
          `${running} more session${running === 1 ? '' : 's'} with nothing pending.`)),
      selItem && h(Panel, { key: selItem.s.key, item: selItem, mode, setMode, forge, answers: data.answers, now, toast, onDone: () => void reload(), onClose: () => { setSel(null); setMode(null) } })),

    data && h('footer', { style: { display: 'flex', flexDirection: 'column', gap: '6px', paddingTop: '12px', borderTop: '.5px solid var(--hair)', fontSize: '12px', color: 'var(--ink-3)' } },
      h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
        h('span', null, `Rady read ${data.sessions.filter(s => s.status === 'active').length} active sessions ${ago(data.at, now)} ago`),
        h('button', { type: 'button', onClick: () => void reload(), disabled: busy, style: S.link }, busy ? 'reading' : 'refresh'),
        h('button', { type: 'button', 'aria-expanded': diag, onClick: () => setDiag(!diag), style: S.link }, diag ? 'hide diagnostics' : 'diagnostics')),
      diag && h('ul', { style: { margin: 0, paddingLeft: '18px', display: 'flex', flexDirection: 'column', gap: '2px' } },
        h('li', null, data.skipped ? `PRs read for the ${REVIEW_CAP} most recent active sessions; ${data.skipped} not read` : 'PRs read for every active session'),
        h('li', null, 'For tickets without a PR of their own, Rady looks for PRs that name the ticket (merge branches into develop or uat)'),
        h('li', null, `${projects.filter(p => !p.chain.length).length} of ${projects.length} projects have no Kioku project brain`),
        h('li', null, '“Where did it leave off?” uses the model from Settings (Haiku by default)'))),

    note && h('div', { role: 'status', style: { position: 'fixed', left: '50%', bottom: '20px', transform: 'translateX(-50%)', zIndex: 60, display: 'flex', alignItems: 'center', gap: '14px', padding: '10px 14px', borderRadius: '14px', background: 'var(--glass-solid)', boxShadow: 'var(--sh-float)' } },
      h('span', { style: { width: '8px', height: '8px', borderRadius: '99px', background: 'var(--green)' } }),
      h('span', null, note.text),
      note.undo && h('button', { type: 'button', onClick: () => void undo(), style: { background: 'none', border: 0, cursor: 'pointer', color: 'var(--blue-ink)', fontWeight: 600, fontSize: '12px', padding: 0 } }, 'Undo')))
}

export default definePanel({ id: 'main', title: 'Rady', component: View })
