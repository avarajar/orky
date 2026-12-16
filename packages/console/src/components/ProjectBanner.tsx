import { type FunctionComponent } from 'preact'
import { useState, useEffect } from 'preact/hooks'
import { ActionButton, showToast } from '@forge-dev/ui'
import { StartInstructionsDrawer } from './StartInstructions.js'
import { BranchInput } from './BranchInput.js'
import { requestJson, errorText } from '../config/api.js'
import { cleanBranch, projectSettingsUrl, type ProjectBase } from '../config/branches.js'

interface ProjectMcps { account: string | null; global: Record<string, unknown>; project: string[]; cw: string[]; plugins: string[] }

export const ProjectBanner: FunctionComponent<{
  project: string
  account?: string
  accounts?: string[]
  onDeleted?: () => void
  onMoved?: () => void
}> = ({ project, account, accounts, onDeleted, onMoved }) => {
  const [mcps, setMcps] = useState<ProjectMcps | null>(null)
  const [activePanel, setActivePanel] = useState<'base' | 'move' | 'delete' | null>(null)
  const [deleteFiles, setDeleteFiles] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [moveTarget, setMoveTarget] = useState('')
  const [moving, setMoving] = useState(false)
  const [instructions, setInstructions] = useState(false)
  const [base, setBase] = useState<ProjectBase | null>(null)
  const [baseDraft, setBaseDraft] = useState('')
  const [savingBase, setSavingBase] = useState(false)

  useEffect(() => {
    let cancelled = false
    setBase(null)
    requestJson<ProjectBase>('GET', projectSettingsUrl(project)).then(b => { if (!cancelled) setBase(b) }).catch(() => {})
    return () => { cancelled = true }
  }, [project])

  const saveBase = async (value: string | null) => {
    setSavingBase(true)
    try {
      const saved = await requestJson<ProjectBase>('PUT', projectSettingsUrl(project), { baseBranch: value })
      setBase(saved)
      setActivePanel(null)
      showToast(saved.baseBranch ? `New tasks start from ${saved.baseBranch}` : 'New tasks start from the repo default', 'success')
    } catch (e) {
      showToast(errorText(e), 'error')
    } finally {
      setSavingBase(false)
    }
  }

  const moveTargets = (accounts ?? []).filter(a => a !== account)

  useEffect(() => {
    let cancelled = false
    const q = new URLSearchParams({ project, ...(account ? { account } : {}) })
    fetch(`/api/cw/mcps?${q.toString()}`)
      .then(r => r.json() as Promise<ProjectMcps>)
      .catch(() => null)
      .then((result) => { if (!cancelled) setMcps(result) })
    return () => { cancelled = true }
  }, [project, account])

  const globalMcps = mcps ? Object.keys(mcps.global) : []
  const projectMcps = mcps?.project ?? []
  const cwMcps = mcps?.cw ?? []
  const plugins = mcps?.plugins ?? []
  const allMcps = [...projectMcps.map(m => `${m} (project)`), ...globalMcps, ...cwMcps.map(m => `${m} (CW)`)]

  const openPanel = (panel: 'base' | 'move' | 'delete') => {
    setActivePanel(activePanel === panel ? null : panel)
    setMoveTarget('')
    setDeleteFiles(false)
  }

  const handleDelete = async () => {
    setDeleting(true)
    try {
      const res = await fetch('/api/cw/delete-project', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ project, deleteFiles })
      })
      const result = await res.json() as { ok: boolean }
      if (result.ok) {
        showToast(`Project "${project}" deleted${deleteFiles ? ' (files removed)' : ''}`, 'info')
        onDeleted?.()
      }
    } catch {
      showToast('Failed to delete project', 'error')
    } finally {
      setDeleting(false)
      setActivePanel(null)
    }
  }

  const handleMove = async () => {
    if (!moveTarget) return
    setMoving(true)
    try {
      const res = await fetch('/api/cw/move-project', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ project, toAccount: moveTarget })
      })
      const result = await res.json() as { ok: boolean; error?: string }
      if (result.ok) {
        showToast(`Project "${project}" moved to "${moveTarget}"`, 'success')
        setActivePanel(null)
        setMoveTarget('')
        onMoved?.()
      } else {
        showToast(result.error ?? 'Failed to move project', 'error')
      }
    } catch {
      showToast('Failed to move project', 'error')
    } finally {
      setMoving(false)
    }
  }

  if (!mcps) return null

  const panel = { padding: '12px 16px', borderTop: '1px solid var(--hair)', display: 'flex', flexDirection: 'column' as const, gap: '10px' }
  const smallBtn = (tone: 'ink' | 'red', on: boolean) => ({
    height: '28px', padding: '0 8px', borderRadius: '8px', border: '1px solid var(--hair-2)', fontSize: '12px', fontWeight: 500,
    background: on ? 'var(--well)' : 'var(--card)', color: tone === 'red' ? 'var(--state-err)' : 'var(--ink)',
  })

  return (
    <section style={{ borderRadius: '12px', background: 'var(--card)', boxShadow: 'inset 0 0 0 1px var(--hair)', overflow: 'hidden' }} aria-label="Project settings">
      <div class="flex items-start flex-wrap" style={{ padding: '16px', gap: '8px 16px' }}>
        <div class="flex-1 min-w-0 flex flex-col" style={{ gap: '4px', fontSize: '12px', color: 'var(--ink-3)' }}>
          <h3 class="truncate" style={{ font: '400 22px/1.2 var(--serif)', color: 'var(--ink)' }}>{project}</h3>
          {account && <span>{account}</span>}
          {allMcps.length > 0 && <span class="truncate" title={allMcps.join(', ')}>MCP · {allMcps.join(', ')}</span>}
          {plugins.length > 0 && <span class="truncate" title={plugins.join(', ')}>Plugins · {plugins.join(', ')}</span>}
          {allMcps.length === 0 && plugins.length === 0 && <span>No MCPs or plugins for this project</span>}
          {base && <span>Tasks start from <span class="mono">{base.baseBranch ?? base.repoDefault ?? 'the repo default'}</span>{base.baseBranch ? '' : ' (repo default)'}</span>}
        </div>
        <button type="button" class="cursor-pointer" style={smallBtn('ink', activePanel === 'base')} aria-expanded={activePanel === 'base'}
          onClick={() => { setBaseDraft(base?.baseBranch ?? ''); openPanel('base') }}>
          Base branch
        </button>
        <button type="button" class="cursor-pointer" style={smallBtn('ink', instructions)} onClick={() => setInstructions(true)}>
          Start instructions
        </button>
        {moveTargets.length > 0 && (
          <button type="button" class="cursor-pointer" style={smallBtn('ink', activePanel === 'move')} aria-expanded={activePanel === 'move'} onClick={() => openPanel('move')}>
            Move to account
          </button>
        )}
        <button type="button" class="cursor-pointer" style={smallBtn('red', activePanel === 'delete')} aria-expanded={activePanel === 'delete'} onClick={() => openPanel('delete')}>
          Delete project
        </button>
      </div>

      {activePanel === 'base' && (
        <div style={panel}>
          <p style={{ fontSize: '13px' }}>The branch new tasks of "{project}" start from. A task can still pick another in New task.</p>
          <BranchInput project={project} label="Base branch" value={baseDraft} onInput={setBaseDraft}
            placeholder={base?.repoDefault ? `${base.repoDefault} (repo default)` : 'Type a branch'} onEnter={() => { if (cleanBranch(baseDraft)) void saveBase(cleanBranch(baseDraft)) }} />
          <div class="flex" style={{ gap: '8px' }}>
            <ActionButton label={savingBase ? 'Saving…' : 'Save'} variant="primary" size="sm" loading={savingBase} disabled={!cleanBranch(baseDraft)} onClick={() => saveBase(cleanBranch(baseDraft))} />
            {base?.baseBranch && <ActionButton label="Use the repo default" variant="secondary" size="sm" disabled={savingBase} onClick={() => saveBase(null)} />}
            <ActionButton label="Cancel" variant="secondary" size="sm" onClick={() => setActivePanel(null)} />
          </div>
        </div>
      )}

      {activePanel === 'move' && (
        <div style={panel}>
          <p style={{ fontSize: '13px' }}>Move "{project}" to a different account.</p>
          <select
            class="field"
            value={moveTarget}
            onChange={(e) => setMoveTarget((e.target as HTMLSelectElement).value)}
          >
            <option value="">Select account…</option>
            {moveTargets.map(a => (
              <option key={a} value={a}>{a}</option>
            ))}
          </select>
          <div class="flex" style={{ gap: '8px' }}>
            <ActionButton label={moving ? 'Moving…' : 'Move project'} variant="primary" size="sm" loading={moving} disabled={!moveTarget} onClick={handleMove} />
            <ActionButton label="Cancel" variant="secondary" size="sm" onClick={() => { setActivePanel(null); setMoveTarget('') }} />
          </div>
        </div>
      )}

      {activePanel === 'delete' && (
        <div style={panel}>
          <p style={{ fontSize: '13px' }}>This unregisters "{project}" from CW.</p>
          <label class="flex items-center cursor-pointer" style={{ gap: '8px', fontSize: '12.5px', color: 'var(--ink-2)' }}>
            <input
              type="checkbox"
              checked={deleteFiles}
              onChange={(e) => setDeleteFiles((e.target as HTMLInputElement).checked)}
            />
            Also delete project files from disk
          </label>
          {deleteFiles && (
            <p style={{ fontSize: '12.5px', color: 'var(--state-err)' }}>This permanently deletes all files. It cannot be undone.</p>
          )}
          <div class="flex" style={{ gap: '8px' }}>
            <ActionButton label={deleting ? 'Deleting…' : deleteFiles ? 'Delete project and files' : 'Unregister project'} variant="destructive" size="sm" loading={deleting} onClick={handleDelete} />
            <ActionButton label="Cancel" variant="secondary" size="sm" onClick={() => { setActivePanel(null); setDeleteFiles(false) }} />
          </div>
        </div>
      )}
      {instructions && <StartInstructionsDrawer kind="project" name={project} onClose={() => setInstructions(false)} />}
    </section>
  )
}
