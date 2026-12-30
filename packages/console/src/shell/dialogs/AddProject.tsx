import { type FunctionComponent } from 'preact'
import { useState } from 'preact/hooks'
import { DirectoryPicker } from '../../components/DirectoryPicker.js'
import { inputValue } from '../../components/Field.js'
import { ModelSelect } from '../../components/ModelPicker.js'
import { FieldVoice } from '../../components/VoiceButton.js'
import { resolveHarness } from '../../config/types.js'
import { appendText } from '../../config/voice.js'
import { harnesses } from '../../hooks/useHarnesses.js'
import { act, isBusy, registerProject, startSession } from '../../state/actions.js'
import { accounts } from '../../state/live.js'
import { dialog, go, toProject, toSession, type Dialog } from '../../state/nav.js'
import { Dlg } from '../Dlg.js'
import { Segment } from '../Segment.js'

type Mode = 'have' | 'idea'
const close = () => { dialog.value = null }
const KEY = 'add project'
const focusOn = (el: HTMLElement | null) => el?.focus()

export const AddProject: FunctionComponent<{ d: Extract<Dialog, { type: 'add-project' }> }> = () => {
  const [mode, setMode] = useState<Mode>('have')
  const [account, setAccount] = useState(accounts.value[0] ?? '')
  const [name, setName] = useState('')
  const [about, setAbout] = useState('')
  const [model, setModel] = useState('')
  const [typing, setTyping] = useState(false)
  const [folder, setFolder] = useState({ path: '', git: false })
  const [inside, setInside] = useState('')

  const have = mode === 'have'
  const busy = isBusy(KEY)
  const doctor = harnesses.value?.available ? harnesses.value.doctor : null
  const harness = doctor ? resolveHarness(undefined, account, {}, doctor) : 'claude'
  const missing = !account.trim() ? 'Write the account it belongs to.'
    : have ? !folder.path ? 'Open the folder you want to add.' : !folder.git ? 'That folder has no Git repository. Open the one marked Git.' : ''
    : !name.trim() ? 'Give it a name.' : !about.trim() ? 'Say what it is.' : ''

  const run = async () => {
    const to = await act(KEY, async () => have
      ? toProject(await registerProject(folder.path, account.trim(), name.trim()))
      : toSession(await startSession({
        type: 'create', project: name.trim(), task: name.trim(), description: about.trim(), account: account.trim(),
        ...(inside ? { directory: inside } : {}), ...(model.trim() ? { model: model.trim() } : {}),
      })), have ? 'Project added' : 'Orky is creating it')
    if (to) go(to)
  }

  return (
    <Dlg title="Add a project" class="o-newp" onClose={close}>
      <form class="o-dl" onSubmit={(e) => { e.preventDefault(); if (!missing && !busy) void run() }}>
        <h2>Add a project</h2>
        <Segment label="Where it comes from" value={mode} onChange={id => setMode(id as Mode)} options={[{ id: 'have', label: 'A folder I have' }, { id: 'idea', label: 'Start from an idea' }]} />
        <div class="o-two">
          <label class="o-lab">Account
            {accounts.value.length
              ? <select class="o-pick" value={account} onChange={(e) => { setAccount(inputValue(e)); setModel('') }}>{accounts.value.map(a => <option key={a} value={a}>{a}</option>)}</select>
              : <input class="o-field" value={account} placeholder="personal" onInput={e => setAccount(inputValue(e))} />}
          </label>
          <label class="o-lab">{have ? 'Name, if not the folder’s' : 'Name'}
            <input class="o-field" data-first value={name} placeholder={have ? folder.path.split('/').pop() || 'my-project' : 'my-new-project'} autocomplete="off" spellcheck={false} onInput={e => setName(inputValue(e))} />
          </label>
        </div>
        {!have && (
          <>
            <div class="o-lab">
              <label for="o-newp-about">What it is</label>
              <div class="o-voiced">
                <textarea id="o-newp-about" class="o-field o-tall" rows={3} value={about} placeholder="One or two sentences are enough, or a link to its ticket or page" onInput={e => setAbout(inputValue(e))} />
                <FieldVoice bottom target="what it is" disabled={busy} onText={text => setAbout(was => appendText(was, text))} />
              </div>
            </div>
            <div class="o-lab">
              <span aria-hidden="true">Model that sets it up</span>
              {typing
                ? <input class="o-field o-mono" ref={focusOn} aria-label="Model" placeholder="The model’s name, or empty for the default" value={model} autocomplete="off" spellcheck={false} onInput={e => setModel(inputValue(e))} onBlur={() => setTyping(false)} />
                : <ModelSelect account={account} harness={harness} accountModel={null} value={model} picked={Boolean(model)} onChange={setModel} onType={() => setTyping(true)} />}
            </div>
          </>
        )}
        <div class="o-lab">
          {have ? 'Its folder' : 'Create it inside. CW picks the place if you do not'}
          {have
            ? <DirectoryPicker key="have" value={folder.path} onChange={(path, git) => setFolder({ path, git })} />
            : <DirectoryPicker key="idea" value={inside} onChange={setInside} />}
        </div>
        <p class="o-sub o-why" role="status">{missing}</p>
        <div class="o-end">
          <button type="button" class="o-btn o-bare" onClick={close}>Cancel</button>
          <button type="submit" class="o-btn o-main" disabled={busy || Boolean(missing)}>{have ? busy ? 'Adding' : 'Add it' : busy ? 'Starting' : 'Create it'}</button>
        </div>
      </form>
    </Dlg>
  )
}
