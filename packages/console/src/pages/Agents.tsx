import { type FunctionComponent } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { ActionButton, showToast } from '@forge-dev/ui'
import type { AgentConfig, AgentProfile, StartType } from '@forge-dev/core'
import { PageHeader } from '../components/PageHeader.js'
import { Field, inputValue } from '../components/Field.js'
import { Dot } from '../components/Dot.js'
import { ModelPicker } from '../components/ModelPicker.js'
import { errorText } from '../config/api.js'
import { findCell, getHarnessStyle } from '../config/types.js'
import { harnessReady, profileFits, profileId, profileSummary } from '../config/models.js'
import { harnesses, loadHarnesses } from '../hooks/useHarnesses.js'
import { agentConfig, loadAgents, saveAgents } from '../hooks/useModels.js'

const TYPES: Array<{ type: StartType; label: string; hint: string }> = [
  { type: 'task', label: 'Tasks', hint: 'Dev sessions, from the composer, voice and modules' },
  { type: 'review', label: 'Reviews', hint: 'Pull request reviews, and Second opinion first' },
  { type: 'loop', label: 'Loops', hint: 'Runs on Claude Code only' },
  { type: 'general', label: 'General sessions', hint: 'Plain sessions; other harnesses keep their account model' },
]

const SUGGESTED: Array<Omit<AgentProfile, 'id'>> = [
  { name: 'Opus thinker', harness: 'claude', model: 'opus' },
  { name: 'Sonnet quick', harness: 'claude', model: 'sonnet' },
  { name: 'Codex reviewer', harness: 'codex' },
]

interface Draft { id: string | null; name: string; account: string; harness: string; model: string }

const ProfileForm: FunctionComponent<{ draft: Draft; accounts: string[]; onChange: (d: Draft) => void; onSave: () => void; onCancel: () => void; saving: boolean }> = ({ draft, accounts, onChange, onSave, onCancel, saving }) => {
  const response = harnesses.value
  const doctor = response?.available ? response.doctor : null
  const harnessNames = doctor?.harnesses.map(h => h.name) ?? ['claude']
  const cell = doctor ? findCell(doctor, draft.account, draft.harness) : undefined
  return (
    <div class="o-pg-set flex flex-col" style={{ gap: '14px' }}>
      <h2 class="o-pg-h">{draft.id ? 'Edit profile' : 'New profile'}</h2>
      <Field label="Name">
        <input class="field" value={draft.name} maxLength={40} placeholder="Codex reviewer" onInput={(e) => onChange({ ...draft, name: inputValue(e) })} />
      </Field>
      <div class="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '12px' }}>
        <Field label="Harness">
          <select class="field" value={draft.harness} onChange={(e) => onChange({ ...draft, harness: inputValue(e), model: '' })}>
            {harnessNames.map(h => <option key={h} value={h}>{getHarnessStyle(h).label}{doctor && !harnessReady(doctor, draft.account, h) ? ' · not ready here' : ''}</option>)}
          </select>
        </Field>
        <Field label="Models from account">
          <select class="field" value={draft.account} onChange={(e) => onChange({ ...draft, account: inputValue(e) })}>
            {accounts.map(a => <option key={a} value={a}>{a}</option>)}
          </select>
        </Field>
      </div>
      <Field plain label="Model">
        <ModelPicker size="md" width="100%" account={draft.account} harness={draft.harness} accountModel={cell?.model ?? null} value={draft.model} onChange={(model) => onChange({ ...draft, model })} />
      </Field>
      <div class="flex" style={{ gap: '8px' }}>
        <ActionButton label="Save profile" loading={saving} disabled={!draft.name.trim()} onClick={onSave} />
        <ActionButton label="Cancel" variant="secondary" onClick={onCancel} />
      </div>
    </div>
  )
}

// named harness and model pairs, and the one each kind of session starts on
export const Agents: FunctionComponent<{ accounts: string[] }> = ({ accounts }) => {
  const [draft, setDraft] = useState<Draft | null>(null)
  const [saving, setSaving] = useState(false)
  const config = agentConfig.value

  useEffect(() => { void loadAgents(); void loadHarnesses() }, [])

  const save = async (next: AgentConfig, done: string): Promise<boolean> => {
    setSaving(true)
    try {
      await saveAgents(next)
      showToast(done, 'success')
      return true
    } catch (err) {
      showToast(errorText(err), 'error')
      return false
    } finally {
      setSaving(false)
    }
  }

  const blank = (): Draft => ({ id: null, name: '', account: accounts[0] ?? '', harness: 'claude', model: '' })
  const edit = (p: AgentProfile): Draft => ({ id: p.id, name: p.name, account: accounts[0] ?? '', harness: p.harness, model: p.model ?? '' })

  const saveDraft = async () => {
    if (!draft) return
    const id = draft.id ?? profileId(draft.name, config.profiles.map(p => p.id))
    const profile: AgentProfile = { id, name: draft.name.trim(), harness: draft.harness, ...(draft.model ? { model: draft.model } : {}) }
    const profiles = draft.id ? config.profiles.map(p => p.id === id ? profile : p) : [...config.profiles, profile]
    // the server drops a default the profile no longer fits
    if (await save({ profiles, defaults: config.defaults }, draft.id ? 'Profile saved' : 'Profile added')) setDraft(null)
  }

  const remove = (p: AgentProfile) => {
    void save({ profiles: config.profiles.filter(x => x.id !== p.id), defaults: config.defaults }, `${p.name} removed`)
  }

  const addSuggested = () => {
    const profiles = [...config.profiles]
    for (const s of SUGGESTED) profiles.push({ ...s, id: profileId(s.name, profiles.map(p => p.id)) })
    void save({ profiles, defaults: config.defaults }, 'Suggested profiles added')
  }

  const setDefault = (type: StartType, id: string) => {
    void save({ profiles: config.profiles, defaults: { ...config.defaults, [type]: id || undefined } }, id ? 'Default saved' : 'Back to the project or account default')
  }

  return (
    <>
      <PageHeader title="Agents" subtitle="Named harness and model pairs, and the one each kind of session starts on">
        {!draft && <ActionButton label="New profile" onClick={() => setDraft(blank())} />}
      </PageHeader>

      <div class="o-pg-col">
        <section class="o-pg-two">
          <div class="o-pg-set">
            <div style={{ paddingBottom: '10px' }}>
              <h2 class="o-pg-h">Starts on</h2>
              <p class="o-pg-p">What a new session uses unless you pick another while you write it.</p>
            </div>
            {TYPES.map(({ type, label, hint }) => {
              const options = config.profiles.filter(p => profileFits(type, p.harness))
              return (
                <label key={type} class="o-pg-row">
                  <span class="o-pg-t"><b>{label}</b><small>{hint}</small></span>
                  <select class="field" style={{ flex: '0 1 232px' }} aria-label={`${label} start on`} value={config.defaults[type] ?? ''} disabled={saving} onChange={(e) => setDefault(type, inputValue(e))}>
                    <option value="">Project or account default</option>
                    {options.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </label>
              )
            })}
          </div>

          <div class="o-pg-stack">
            {draft && <ProfileForm draft={draft} accounts={accounts} saving={saving} onChange={setDraft} onSave={() => void saveDraft()} onCancel={() => setDraft(null)} />}

            <div class="o-pg-set">
              <h2 class="o-pg-h" style={{ paddingBottom: '8px' }}>Profiles</h2>
              {config.profiles.length === 0 && (
                <div class="flex flex-col" style={{ gap: '14px' }}>
                  <p class="o-pg-p">No profiles yet. A profile names a harness and a model, like Codex reviewer or Opus thinker.</p>
                  <div><ActionButton label="Add the suggested ones" variant="secondary" loading={saving} onClick={addSuggested} /></div>
                </div>
              )}
              {config.profiles.map(p => {
                const usedBy = TYPES.filter(t => config.defaults[t.type] === p.id).map(t => t.label.toLowerCase())
                return (
                  <div key={p.id} class="o-pg-row">
                    <Dot color={getHarnessStyle(p.harness).color} />
                    <span class="o-pg-t">
                      <b>{p.name}</b>
                      <small>{profileSummary(p)}{usedBy.length > 0 ? ` · starts ${usedBy.join(', ')}` : ''}</small>
                    </span>
                    <ActionButton label="Edit" variant="secondary" size="sm" onClick={() => setDraft(edit(p))} />
                    <ActionButton label="Remove" variant="danger" size="sm" onClick={() => remove(p)} />
                  </div>
                )
              })}
            </div>
          </div>
        </section>
      </div>
    </>
  )
}
