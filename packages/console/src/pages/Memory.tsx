import { Fragment, type FunctionComponent } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { ActionButton, Badge, EmptyState, Tabs, showToast } from '@forge-dev/ui'
import type { KiokuBrain, KiokuWrite } from '@forge-dev/core'
import { PageHeader } from '../components/PageHeader.js'
import { errorText, postJson } from '../config/api.js'
import { kindToken, shortAgo, tierToken } from '../config/types.js'
import { brainName, chainFor, kioku, loadKioku, loadKiokuVersions, sumPages, watchKioku } from '../hooks/useKioku.js'
import { Dot } from '../components/Dot.js'
import { NewMemory } from '../components/NewMemory.js'
import { AreaForm, LinkBrain, NewBrain, PublishBrain } from '../components/BrainForms.js'
import { KiokuLabs, KiokuVersions, PluginMismatch, TryVersion } from '../components/KiokuVersions.js'

interface MemoryProps {
  project: string | null
  onProject: (project: string | null) => void
}

const GROUPS = [
  { label: 'Personal', tiers: ['personal'] },
  { label: 'Projects', tiers: ['project', 'client'] },
  { label: 'Team', tiers: ['team'] },
]

const VERB_TOKEN: Record<string, string> = { save: '--green', update: '--blue', supersede: '--blue', evolve: '--purple', link: '--teal', confirm: '--green', retire: '--red', forget: '--red' }

const KindBar: FunctionComponent<{ brain: KiokuBrain }> = ({ brain }) => {
  const kinds = Object.entries(brain.kinds).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])
  return (
    <>
      <div class="flex overflow-hidden" style={{ height: '6px', borderRadius: '99px', background: 'var(--fill-2)' }}>
        {kinds.map(([kind, n]) => <span key={kind} title={`${kind} ${n}`} style={{ width: `${(n / brain.pages) * 100}%`, background: `var(${kindToken(kind)})` }} />)}
      </div>
      <div class="flex flex-wrap" style={{ gap: '3px 12px', fontSize: '12px', color: 'var(--ink-2)' }}>
        {kinds.slice(0, 3).map(([kind, n]) => (
          <span key={kind} class="inline-flex items-center" style={{ gap: '4px' }}>
            <Dot color={`var(${kindToken(kind)})`} />{kind} {n}
          </span>
        ))}
      </div>
    </>
  )
}

// one dialog of the page at a time
type Dialog = { kind: 'memory' | 'brain' | 'link' } | { kind: 'area' | 'publish'; brain: KiokuBrain } | { kind: 'version'; version: string }

const BrainCard: FunctionComponent<{ brain: KiokuBrain; usedBy?: string[]; showTier?: boolean; onDialog: (d: Dialog) => void }> = ({ brain, usedBy, showTier, onDialog }) => {
  const token = tierToken(brain.tier)
  return (
    <div class="o-pg-set flex flex-col" style={{ gap: '10px' }}>
      <div class="flex items-center" style={{ gap: '8px' }}>
        {showTier && brain.tier && <Badge label={brain.tier} color={`var(${token})`} />}
        <span class="o-pg-h truncate" title={brain.folder}>{brainName(brain)}</span>
        <span class="flex-1" />
        <span class="o-pg-sm shrink-0">{brain.onDisk ? (brain.touched ? shortAgo(brain.touched) : 'quiet') : 'not on disk'}</span>
      </div>
      <div class="num" style={{ fontSize: '26px', fontWeight: 600, lineHeight: 1, letterSpacing: '-0.018em' }}>
        {brain.pages} <span style={{ fontSize: '13px', fontWeight: 400, letterSpacing: 0, color: 'var(--ink-3)' }}>pages</span>
      </div>
      {brain.pages > 0 && <KindBar brain={brain} />}
      {usedBy && (
        <div class="flex flex-wrap" style={{ gap: '4px' }}>
          {brain.tier === 'personal'
            ? <span class="o-pg-sm">loads in every session</span>
            : usedBy.length === 0
              ? <span class="o-pg-sm">no CW project loads it</span>
              : usedBy.map(p => <Badge key={p} label={p} variant="neutral" />)}
        </div>
      )}
      {brain.onDisk && (
        <div class="flex items-center" style={{ gap: '12px', paddingTop: '10px', marginTop: 'auto', borderTop: '.5px solid var(--hair)' }}>
          <button type="button" class="o-pg-link" onClick={() => onDialog({ kind: 'area', brain })}>+ Area</button>
          <span class="flex-1" />
          {!brain.remote && (
            <>
              <span class="o-pg-sm">only on this machine</span>
              <button type="button" class="o-pg-link" onClick={() => onDialog({ kind: 'publish', brain })}>Publish…</button>
            </>
          )}
        </div>
      )}
    </div>
  )
}

const Activity: FunctionComponent<{ writes: KiokuWrite[] }> = ({ writes }) => (
  <section class="o-pg-sect">
    <div class="o-pg-hd"><h2 class="o-pg-h">Recent activity</h2><span class="o-pg-p">Last 2 weeks</span></div>
    <div class="o-pg-set o-pg-rows">
    {writes.length === 0 && <p class="o-pg-p" style={{ padding: '14px 0' }}>Nothing written lately.</p>}
    {writes.map(w => (
      <div key={`${w.brain}:${w.path}:${w.date}:${w.verb}`} class="o-pg-row" style={{ minHeight: '44px' }}>
        <span class="shrink-0" style={{ width: '82px' }}><Badge label={w.verb} color={`var(${VERB_TOKEN[w.verb] ?? '--ink-2'})`} /></span>
        <span class="o-pg-t" title={w.path}>{w.title}</span>
        <span class="o-pg-p">{w.brain}{w.author ? ` · ${w.author}` : ''} · {shortAgo(w.date)}</span>
      </div>
    ))}
    </div>
  </section>
)

export const Memory: FunctionComponent<MemoryProps> = ({ project, onProject }) => {
  const [opening, setOpening] = useState(false)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const closeDialog = () => setDialog(null)
  useEffect(() => watchKioku(), [])
  const status = kioku.value
  const installed = status?.installed === true
  // versions and labs are read only while the page is open, labs only where they show
  useEffect(() => { if (installed) void loadKiokuVersions(false, !project) }, [installed, project])
  const tryVersion = (version: string) => setDialog({ kind: 'version', version })

  const openViewer = async () => {
    // opened before the request so the browser does not treat it as a popup
    const tab = window.open('', '_blank')
    setOpening(true)
    try {
      const { address } = await postJson<{ address: string }>('/api/kioku/viewer', {})
      if (tab) tab.location.href = address
      else {
        // the desktop app refuses blank windows and opens real addresses in the browser
        window.open(address, '_blank')
        showToast(`Viewer running at ${address}`, 'info')
      }
      void loadKioku()
    } catch (err) {
      tab?.close()
      showToast(errorText(err), 'error')
    } finally {
      setOpening(false)
    }
  }

  const stopViewer = async () => {
    await fetch('/api/kioku/viewer', { method: 'DELETE' }).catch(() => {})
    void loadKioku()
  }

  const brains = status?.brains ?? []
  const projects = status?.projects ?? {}
  // projects with a brain of their own or a team's, plus the one picked in the sidebar
  const options = Object.keys(projects).filter(p => projects[p].some(l => l.tier !== 'personal')).sort()
  if (project && !options.includes(project)) options.unshift(project)
  const chain = project ? chainFor(project) : []
  const usedBy = (b: KiokuBrain) => Object.keys(projects).filter(p => projects[p].some(l => l.name === brainName(b))).sort()
  const shown = new Set(chain.map(brainName))
  const activity = (status?.activity ?? []).filter(w => !project || shown.has(w.brain)).slice(0, 15)

  const subtitle = !installed
    ? 'Kioku brains on this machine'
    : project
      ? `${project} · ${sumPages(chain)} pages its sessions can recall`
      : `Kioku ${status.version ?? ''} · ${sumPages(brains)} pages in ${brains.length} brain${brains.length === 1 ? '' : 's'}`

  return (
    <>
      <PageHeader title="Memory" subtitle={subtitle}>
        {status?.viewer && <ActionButton label="Stop viewer" variant="secondary" onClick={stopViewer} />}
        <ActionButton label="Refresh" variant="secondary" onClick={() => loadKioku(true).then(async () => { if (installed) await loadKiokuVersions(true, !project) })} />
        <ActionButton label="New brain" variant="secondary" disabled={!installed} onClick={() => setDialog({ kind: 'brain' })} />
        <ActionButton label="New memory" variant="secondary" disabled={!brains.some(b => b.onDisk)} onClick={() => setDialog({ kind: 'memory' })} />
        <ActionButton label={status?.viewer ? 'Viewer open ↗' : 'Open viewer'} variant="primary" disabled={!installed || opening} onClick={openViewer} />
      </PageHeader>

      <div class="o-pg-col">
        {status && !status.installed && (
          <p class="o-pg-note o-pg-red">
            Kioku is not installed. Install it from <code>monoku/kioku</code> with its <code>install.sh</code>, which puts <code>kioku</code> in <code>~/.local/bin</code>.
          </p>
        )}

        {installed && <PluginMismatch onTry={tryVersion} />}

        {installed && !project && (
          <div class="o-pg-two">
            <KiokuVersions onTry={tryVersion} />
            <KiokuLabs />
          </div>
        )}

        {installed && brains.length === 0 && (
          <EmptyState icon="i-lucide-brain" title="No brains yet" description="New brain makes one on this machine: a personal one for what you learn anywhere, a project or team one to share." />
        )}

        {brains.length > 0 && options.length > 0 && (
          <div class="flex">
            <Tabs size="sm" label="Project" tabs={[{ id: '', label: 'All' }, ...options.map(p => ({ id: p, label: p }))]} active={project ?? ''} onChange={(id) => onProject(id || null)} />
          </div>
        )}

        {brains.length > 0 && !project && (
          // groups sit side by side, each as wide as its cards, and wrap when they do not fit
          <div class="flex flex-wrap" style={{ gap: '24px 16px' }}>
            {GROUPS.map(group => {
              const list = brains.filter(b => group.tiers.includes(b.tier ?? ''))
              if (list.length === 0) return null
              return (
                <section key={group.label} class="flex flex-col min-w-0" style={{ gap: '10px', flex: `${list.length} 1 min(100%, ${list.length * 250}px)` }}>
                  <h2 class="o-pg-h flex items-center" style={{ gap: '8px', padding: '0 2px' }}>
                    {group.label}
                    {list.length > 1 && <span style={{ fontWeight: 400, color: 'var(--ink-3)' }}>{list.length}</span>}
                  </h2>
                  <div class="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 240px), 1fr))', gap: '14px' }}>
                    {list.map(b => <BrainCard key={b.key} brain={b} usedBy={usedBy(b)} onDialog={setDialog} />)}
                  </div>
                </section>
              )
            })}
          </div>
        )}

        {project && chain.length > 0 && (
          <div class="flex flex-wrap items-center" style={{ gap: '10px' }}>
            {chain.map((b, i) => (
              <Fragment key={b.key}>
                {i > 0 && <span class="i-lucide-chevron-right shrink-0" aria-hidden="true" style={{ width: '16px', height: '16px', color: 'var(--ink-3)' }} />}
                <div class="min-w-0" style={{ flex: '1 1 220px' }}><BrainCard brain={b} showTier onDialog={setDialog} /></div>
              </Fragment>
            ))}
          </div>
        )}

        {project && installed && !chain.some(b => b.tier !== 'personal') && (
          <div class="o-pg-note flex items-center flex-wrap" style={{ gap: '12px' }}>
            <span class="flex-1">{project} has no project or team brain, so its sessions recall only yours.</span>
            <ActionButton label="Give it a brain" variant="secondary" size="sm" onClick={() => setDialog({ kind: 'link' })} />
          </div>
        )}

        {brains.length > 0 && <Activity writes={activity} />}

        {installed && (
          <p class="o-pg-p" style={{ padding: '0 2px' }}>
            Open viewer starts <code>kioku web</code>: the graph of every page, each page with its history, lint and the latest changes. It opens in its own tab and stops with Orky.
          </p>
        )}
      </div>

      {dialog?.kind === 'memory' && <NewMemory project={project} onClose={closeDialog} />}
      {dialog?.kind === 'brain' && <NewBrain onClose={closeDialog} />}
      {dialog?.kind === 'link' && project && <LinkBrain project={project} onClose={closeDialog} />}
      {dialog?.kind === 'area' && <AreaForm brain={dialog.brain} onClose={closeDialog} />}
      {dialog?.kind === 'publish' && <PublishBrain brain={dialog.brain} onClose={closeDialog} />}
      {dialog?.kind === 'version' && <TryVersion version={dialog.version} onClose={closeDialog} />}
    </>
  )
}
