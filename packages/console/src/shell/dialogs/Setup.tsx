import { type ComponentChildren, type FunctionComponent } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { showToast } from '@forge-dev/ui'
import { BranchInput } from '../../components/BranchInput.js'
import { ClaudeTools } from '../../components/ClaudeTools.js'
import { inputValue } from '../../components/Field.js'
import { copyText } from '../../config/api.js'
import { cleanBranch } from '../../config/branches.js'
import { disabledFor, loadedMcps, loadStartTools, mcpDefaults, startToolsOf } from '../../config/mcps.js'
import { plural } from '../../config/words.js'
import { brainName, useKiokuChain } from '../../hooks/useKioku.js'
import { stackParts, useProjectStack } from '../../hooks/useProjectStack.js'
import { act, isBusy, loadRepositories, moveProject, removeProject } from '../../state/actions.js'
import { accounts, projectOfId, sessionsIn, type ProjectView } from '../../state/live.js'
import { dialog, go, HOME, lastProject, route, toPage, type Dialog, type SetupPart } from '../../state/nav.js'
import { forgetPage } from '../../state/projectPages.js'
import { bases, instructions, instructionsLine, loadBase, loadInstructions, saveBase, scopeKey } from '../../state/projectSetup.js'
import { Dlg } from '../Dlg.js'
import { Icon } from '../Icon.js'
import { repositoryOf } from '../menus.js'

const close = () => { dialog.value = null }

const Row: FunctionComponent<{ label: string; about: ComponentChildren }> = ({ label, about, children }) => (
  <div class="o-mrow"><span class="o-ml">{label}<small>{about}</small></span>{children}</div>
)

const Account: FunctionComponent<{ p: ProjectView; focus: boolean }> = ({ p, focus }) => {
  const [to, setTo] = useState('')
  const pick = useRef<HTMLSelectElement>(null)
  useEffect(() => { if (focus) pick.current?.focus() }, [])
  const key = `move ${p.id}`
  const busy = isBusy(key)
  const move = async () => {
    const ok = await act(key, async () => { await moveProject(p.id, to); return true }, `${p.id} moved to ${to}`)
    if (!ok) return
    setTo('')
    void loadInstructions('project', p.id).catch(() => {})
  }
  const own = instructions.value[scopeKey('project', p.id)]?.view.config
  return (
    <>
      <Row label="Account" about={to ? `Moves from ${p.account} to ${to}` : 'New sessions run on it'}>
        {accounts.value.length > 1
          ? <select ref={pick} class="o-pick" aria-label="Account" disabled={busy} value={to || p.account} onChange={(e) => { const v = inputValue(e); setTo(v === p.account ? '' : v) }}>{accounts.value.map(a => <option key={a} value={a}>{a}</option>)}</select>
          : <span>{p.account}</span>}
      </Row>
      {to && (
        <div class="o-cm">
          <p class="o-sub">Sessions already open stay on {p.account}. New ones use {to}, with its MCPs and limits{own ? '' : ', and its start instructions'}.</p>
          <div class="o-acts">
            <button type="button" class="o-btn o-main" disabled={busy} onClick={() => { void move() }}>{busy ? 'Moving' : `Move to ${to}`}</button>
            <button type="button" class="o-btn o-bare" disabled={busy} onClick={() => setTo('')}>Cancel</button>
          </div>
        </div>
      )}
    </>
  )
}

const Base: FunctionComponent<{ p: ProjectView; opened: boolean }> = ({ p, opened }) => {
  const setting = bases.value[p.id]
  const own = setting?.baseBranch ?? ''
  const [open, setOpen] = useState(opened)
  const [draft, setDraft] = useState<string | null>(null)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { if (open) box.current?.querySelector('input')?.focus() }, [open])
  const busy = isBusy(`base ${p.id}`)
  const branch = cleanBranch(draft ?? own)
  const save = async (value: string) => { if (await saveBase(p.id, value)) { setOpen(false); setDraft(null) } }
  return (
    <>
      <Row label="Base branch" about={own ? `Set for this project. The repository’s is ${setting?.repoDefault ?? 'unknown'}` : 'The repository’s default. New Dev tasks start here'}>
        <button type="button" class="o-btn o-mono" aria-expanded={open} aria-label={`Change the base branch, now ${own || (setting?.repoDefault ?? 'unknown')}`} onClick={() => { setOpen(!open); setDraft(null) }}>
          <span class="o-cut">{own || (setting?.repoDefault ?? 'Choose')}</span>
        </button>
      </Row>
      {open && (
        <div class="o-cm" ref={box}>
          <BranchInput project={p.id} label="Base branch" value={draft ?? own} onInput={setDraft} placeholder={setting?.repoDefault ?? 'main'} onPick={(next) => { void save(next) }} onEnter={() => { if (branch && !busy) void save(branch) }} />
          <div class="o-acts">
            <button type="button" class="o-btn o-main" disabled={busy || !branch || branch === own} onClick={() => { void save(branch) }}>{busy ? 'Saving' : 'Save'}</button>
            {own && <button type="button" class="o-btn o-bare" disabled={busy} onClick={() => { void save('') }}>Use the repository’s default</button>}
          </div>
        </div>
      )}
    </>
  )
}

const Tools: FunctionComponent<{ p: ProjectView }> = ({ p }) => {
  const [open, setOpen] = useState(false)
  // switches pressed and not made the usual ones
  const [off, setOff] = useState<string[] | undefined>(undefined)
  useEffect(() => { setOff(undefined); void loadStartTools(p.id, p.account) }, [p.id, p.account])
  const tools = startToolsOf(p.id, p.account)
  const mcps = tools ? loadedMcps(tools) : []
  const usual = disabledFor(mcps, 'defaults', mcpDefaults.value)
  const about = tools === undefined ? 'Reading them' : !tools ? 'They could not be read' : !mcps.length ? 'None' : usual.length ? `${mcps.length - usual.length} of ${mcps.length} on by default` : `All ${mcps.length} on by default`
  return (
    <>
      <Row label="MCPs and plugins" about={about}>
        {tools && <button type="button" class="o-btn" aria-expanded={open} aria-label="MCPs and plugins" onClick={() => { setOpen(!open); setOff(undefined) }}>{open ? 'Hide' : 'Show'}</button>}
      </Row>
      {open && tools && <div class="o-cm"><ClaudeTools tools={tools} disabled={off ?? usual} onChange={setOff} />{off && <p class="o-sub">Not saved until you make them the usual ones, which every project starts with.</p>}</div>}
    </>
  )
}

// removing leaves the code alone unless you ask, and then you write the name
const Remove: FunctionComponent<{ p: ProjectView; opened: boolean }> = ({ p, opened }) => {
  const [open, setOpen] = useState(opened)
  const [files, setFiles] = useState(false)
  const [name, setName] = useState('')
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { if (open) { box.current?.scrollIntoView({ block: 'nearest' }); box.current?.focus({ preventScroll: true }) } }, [open])
  if (!open) return <div class="o-gone"><button type="button" class="o-txt o-bad" onClick={() => setOpen(true)}>Remove project</button></div>

  const own = sessionsIn(p.id)
  const live = own.filter(s => s.live).length
  const key = `remove ${p.id}`
  const busy = isBusy(key)
  const run = async () => {
    const r = route.value
    const here = r.v === 'project' ? r.id === p.id : r.v === 'session' && r.id.startsWith(`${p.id}::`)
    const done = await act(key, async () => ({ folder: await removeProject(p.id, files) }))
    if (!done) return
    forgetPage(p.id)
    if (files && !done.folder) showToast(`${p.id} left Orky, but its folder could not be deleted`, 'error')
    else showToast(files ? `${p.id} and its folder are gone` : `${p.id} left Orky. Its folder is still there`, 'success')
    if (here) go(HOME)
    else close()
  }
  return (
    <div class="o-gone o-box" ref={box} tabIndex={-1}>
      <h3>Remove {p.id} from Orky?</h3>
      {live > 0
        ? <p class="o-sub">{plural(live, 'session')} still {live === 1 ? 'has' : 'have'} a running agent. Mark {live === 1 ? 'it' : 'them'} as done first.</p>
        : (
          <>
            <p class="o-sub">It leaves the list with its {own.length > 0 && `${plural(own.length, 'session')}, `}page, session notes and own start instructions. That cannot be undone.{!files && ' The folder and its code stay.'}</p>
            <label class="o-chk"><input type="checkbox" checked={files} disabled={busy} onChange={(e) => { setFiles(e.currentTarget.checked); setName('') }} />Also delete its folder from this Mac</label>
            {files && (
              <label class="o-lab">This deletes {p.folder}, with any work not pushed. Write {p.id} to confirm
                <input class="o-field o-mono" value={name} autocomplete="off" spellcheck={false} onInput={e => setName(inputValue(e))} />
              </label>
            )}
          </>
        )}
      <div class="o-acts">
        <button type="button" class="o-btn o-bare" disabled={busy} onClick={() => { setOpen(false); setFiles(false); setName('') }}>Keep it</button>
        {live === 0 && <button type="button" class="o-btn o-danger" disabled={busy || (files && name !== p.id)} onClick={() => { void run() }}>{busy ? 'Removing' : files ? 'Remove and delete the folder' : 'Remove project'}</button>}
      </div>
    </div>
  )
}

const Settings: FunctionComponent<{ p: ProjectView; part?: SetupPart }> = ({ p, part }) => {
  useEffect(() => {
    void loadBase(p.id)
    void loadInstructions('project', p.id).catch(() => {})
    void loadRepositories()
  }, [p.id])
  const repository = repositoryOf(p)
  const ins = instructions.value[scopeKey('project', p.id)]?.view
  const stack = useProjectStack(p.id)
  const chain = useKiokuChain(p.id)
  return (
    <div class="o-dl">
      <h2>{p.title} settings</h2>
      <p>New sessions start with this.</p>
      <div class="o-group">
        <Row label="Repository" about={repository?.replace('https://', '') ?? 'No remote found'}>
          {repository && (
            <div class="o-acts2">
              <a class="o-btn" href={repository} target="_blank" rel="noreferrer">Open</a>
              <button type="button" class="o-btn" aria-label="Copy the repository link" onClick={() => copyText(repository, 'Repository link')}><Icon name="copy" />Copy</button>
            </div>
          )}
        </Row>
        <Row label="Folder" about={<span class="o-mono" title={p.folder}>{p.folder}</span>}>
          <button type="button" class="o-btn" aria-label="Copy the folder path" onClick={() => copyText(p.folder, 'Folder path')}><Icon name="copy" />Copy</button>
        </Row>
        <Account p={p} focus={part === 'move'} />
        <Base p={p} opened={part === 'base'} />
        <Row label="Start instructions" about={ins ? instructionsLine(ins) : 'What every new Dev task reads first'}>
          <button type="button" class="o-btn" aria-label="Open the start instructions" onClick={() => { dialog.value = { type: 'instructions', kind: 'project', name: p.id } }}>{ins?.config ? 'Edit' : 'Open'}</button>
        </Row>
        <Tools p={p} />
        <Row label="Stack" about={stack === undefined ? 'Looking at it' : stackParts(stack).join(', ') || 'Nothing recognised in its folder'} />
        <Row label="Memory" about={chain.map(brainName).join(', then ') || 'No brain linked'}>
          <button type="button" class="o-btn" aria-label="Open Memory" onClick={() => { lastProject.value = p.id; go(toPage('memory')) }}>{chain.length ? 'Open' : 'Link'}</button>
        </Row>
      </div>
      <Remove p={p} opened={part === 'remove'} />
      <div class="o-end"><button type="button" class="o-btn o-main" onClick={close}>Done</button></div>
    </div>
  )
}

export const Setup: FunctionComponent<{ d: Extract<Dialog, { type: 'setup' }> }> = ({ d }) => {
  const p = projectOfId(d.project)
  if (!p) return null
  return <Dlg title={`${p.title} settings`} class="o-setup" onClose={close}><Settings key={d.project} p={p} part={d.part} /></Dlg>
}
