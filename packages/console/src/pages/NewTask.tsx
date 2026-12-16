import { type FunctionComponent } from 'preact'
import { useState, useEffect, useRef } from 'preact/hooks'
import { ActionButton, Drawer, Tabs, ToggleSwitch, showToast } from '@forge-dev/ui'
import type { CWSession } from '@forge-dev/core'
import { findCell, getHarnessStyle, soft } from '../config/types.js'
import { modelApplies, pickHarness, pickModel, profileSummary, readyProfiles } from '../config/models.js'
import { agentConfig } from '../hooks/useModels.js'
import { ModelPicker } from '../components/ModelPicker.js'
import { Dot } from '../components/Dot.js'
import { effectiveType, inferTask, slugOf } from '../config/inference.js'
import { startInput, setStartInput, startAccount, startProject, typeOverride } from '../state/startTask.js'
import { harnesses, loadHarnesses, missingTicketToken, supportsIn, ticketSourceOf } from '../hooks/useHarnesses.js'
import { HarnessPicker, harnessUnavailableReason } from '../components/HarnessPicker.js'
import { ClaudeTools } from '../components/ClaudeTools.js'
import { MAX_DISABLED } from '../config/mcps.js'
import { InferenceLine, TypeSegmented, type ProjectMap } from '../components/StartCard.js'
import { Field, labelStyle } from '../components/Field.js'
import { Combobox, projectOptions } from '../components/Combobox.js'
import { useAutoFocus } from '../hooks/useAutoFocus.js'
import { FIELD_MIC_PAD, FieldVoice, VoiceTextarea } from '../components/VoiceButton.js'
import { announceSessionEnv, type StartedEnv } from '../hooks/useInfra.js'
import { appendText } from '../config/voice.js'
import { BranchInput } from '../components/BranchInput.js'
import { requestJson } from '../config/api.js'
import { baseHint, cleanBranch, projectSettingsUrl, type ProjectBase } from '../config/branches.js'

interface NewTaskProps {
  projects: ProjectMap
  accounts: string[]
  initialAccount?: string
  initialProject?: string
  onClose: () => void
  onCreated: (session?: CWSession) => void
  onOpenAccounts?: () => void
}

const TITLES = { dev: 'New dev task', review: 'Review a pull request', loop: 'New loop', general: 'New session' }

const HELP = {
  dev: 'A worktree session that ends in a pull request. Paste a Linear or Notion link and the ticket lands in TASK_NOTES.md first.',
  review: 'Opens a pull request in a review worktree and walks the agent through the diff.',
  loop: 'A recurring Claude Code /loop on one project — babysit PRs, fix failing tests, work a backlog.',
  general: 'A plain agent session on an account, optionally inside a project. No worktree.',
}

const NAME_LABEL = { dev: 'Task name or ticket URL', review: 'Pull request number or URL', loop: 'Loop prompt', general: '' }
const NAME_HINT = { dev: 'fix-auth or https://linear.app/…', review: '42 or https://github.com/…/pull/42', loop: 'Babysit my open PRs…', general: '' }

const WORKFLOWS = [{ id: '', label: 'Auto' }, { id: 'feature', label: 'feature' }, { id: 'bugfix', label: 'bugfix' }, { id: 'refactor', label: 'refactor' }]

const fieldStyle = { boxShadow: 'var(--shadow-s)' }

const quote = (s: string) => (/^[\w./:#-]+$/.test(s) ? s : `"${s.replace(/"/g, '\\"')}"`)

export const NewTask: FunctionComponent<NewTaskProps> = ({
  projects, accounts, initialAccount, initialProject, onClose, onCreated, onOpenAccounts,
}) => {
  const type = effectiveType(startInput.value, typeOverride.value)
  const [selectedAccount, setSelectedAccount] = useState('')
  const [project, setProject] = useState('')
  const [description, setDescription] = useState('')
  const [workflow, setWorkflow] = useState('')
  const [model, setModel] = useState('')
  const [skipPermissions, setSkipPermissions] = useState(false)
  const [starting, setStarting] = useState(false)
  const [loopInterval, setLoopInterval] = useState('')
  const [harness, setHarness] = useState('claude')
  // MCP tool prefixes the session starts without; another account or project has other MCPs
  const [disabledMcps, setDisabledMcps] = useState<string[]>([])
  const nameRef = useAutoFocus<HTMLInputElement>()
  // a task's own base branch; empty starts from the project's setting, else the repo default
  const [base, setBase] = useState('')
  const [projectBase, setProjectBase] = useState<ProjectBase | null>(null)
  useEffect(() => {
    setBase('')
    setProjectBase(null)
    if (!project) return
    let cancelled = false
    requestJson<ProjectBase>('GET', projectSettingsUrl(project)).then(b => { if (!cancelled) setProjectBase(b) }).catch(() => {})
    return () => { cancelled = true }
  }, [project])

  useEffect(() => { loadHarnesses() }, [])
  useEffect(() => { setDisabledMcps([]) }, [selectedAccount, project])

  const response = harnesses.value
  const doctor = response?.available ? response.doctor : null

  const projectNames = Object.keys(projects)
  const isGeneral = type === 'general'
  const isReview = type === 'review'
  const isLoop = type === 'loop'
  const task = startInput.value
  const loopIntervalValid = !loopInterval.trim() || /^\d+[smh]$/.test(loopInterval.trim())

  const accountList = accounts.length > 0
    ? accounts
    : Array.from(new Set(Object.values(projects).map(p => p.account).filter(Boolean))).sort()

  const filteredProjectNames = selectedAccount
    ? projectNames.filter(n => projects[n]?.account === selectedAccount)
    : projectNames

  // On mount: set initial account and project (runs once)
  useEffect(() => {
    const derivedAccount = initialProject && !initialAccount && projects[initialProject]
      ? projects[initialProject].account
      : undefined
    const wanted = initialAccount ?? derivedAccount
    const acc = wanted && accountList.includes(wanted) ? wanted : accountList[0] ?? ''
    setSelectedAccount(acc)
    const projs = acc ? projectNames.filter(n => projects[n]?.account === acc) : projectNames
    const proj = initialProject && projs.includes(initialProject)
      ? initialProject
      : (!isGeneral && projs.length > 0) ? projs[0] : ''
    if (proj) setProject(proj)
  }, [])

  // a general session may run outside any project; the others need one
  const mounted = useRef(false)
  useEffect(() => {
    if (!mounted.current) { mounted.current = true; return }
    if (!isGeneral && !project && filteredProjectNames.length > 0) setProject(filteredProjectNames[0])
  }, [isGeneral])

  const handleAccountChange = (acc: string) => {
    setSelectedAccount(acc)
    const projs = projectNames.filter(n => projects[n]?.account === acc)
    if (!isGeneral && projs.length > 0 && !projs.includes(project)) {
      setProject(projs[0])
    } else if (isGeneral && project && !projs.includes(project)) {
      setProject('')
    }
  }

  const config = agentConfig.value
  const defaultHarness = pickHarness(type, project || undefined, selectedAccount, projects, doctor, config)

  // the harness and the model change together, so a pick never resets the other
  const choose = (h: string, m = pickModel(type, h, config)) => {
    setHarness(h)
    setModel(m)
  }

  useEffect(() => {
    if (!doctor || !selectedAccount) return
    choose(defaultHarness)
  }, [response?.available, selectedAccount, project, type, config])

  const cell = doctor ? findCell(doctor, selectedAccount, harness) : undefined
  const canSkipPermissions = !doctor || supportsIn(response, harness, 'skip_permissions')
  const showModel = !doctor || modelApplies(type, harness)
  const harnessBlocked = doctor ? harnessUnavailableReason(harness, cell, isLoop) : null
  const harnessName = getHarnessStyle(harness).label

  useEffect(() => {
    if (!canSkipPermissions) setSkipPermissions(false)
  }, [harness])

  const profiles = readyProfiles(type, selectedAccount, doctor, config)

  const ticketSource = ticketSourceOf(task)
  const missingToken = missingTicketToken(response, harness, task)

  const missingInput = (!isGeneral && !task.trim()) || (isLoop && !loopIntervalValid) || (!isGeneral && !project)
  const disabled = missingInput || Boolean(harnessBlocked)

  const handleStart = async () => {
    if (disabled) return
    setStarting(true)
    try {
      const body: Record<string, unknown> = {
        type,
        account: selectedAccount || undefined,
        skipPermissions: skipPermissions || undefined,
      }
      if (doctor) body.harness = harness
      if (isLoop) {
        body.project = project
        body.loopPrompt = task.trim()
        body.loopInterval = loopInterval.trim() || undefined
      } else if (!isGeneral) {
        body.project = project
        body.task = task.trim()
        body.description = description.trim() || undefined
        body.workflow = workflow || undefined
        if (type === 'dev' && cleanBranch(base)) body.base = cleanBranch(base)
      } else if (project) {
        body.project = project
      }
      body.model = showModel ? (model || undefined) : undefined
      if (harness === 'claude' && disabledMcps.length > 0) body.disabledMcps = disabledMcps.slice(0, MAX_DISABLED)

      const res = await fetch('/api/cw/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      })
      const result = await res.json() as { ok: boolean; error?: string; session?: CWSession; env?: StartedEnv }
      if (result.ok) {
        showToast(isGeneral ? 'Session started' : isLoop ? 'Loop started' : 'Task started', 'success')
        if (!isGeneral) setStartInput('')
        announceSessionEnv(result.env, showToast)
        onCreated(result.session)
      } else {
        showToast(result.error ?? 'Failed to start', 'error')
      }
    } catch {
      showToast('Failed to start', 'error')
    } finally {
      setStarting(false)
    }
  }

  const acct = selectedAccount || accountList[0] || 'default'
  const command = isGeneral ? `cw launch ${quote(acct)}`
    : isLoop ? `cw loop ${project || '<project>'} ${quote(task.trim() || '<prompt>')}${loopInterval.trim() ? ` --every ${loopInterval.trim()}` : ''}`
    : isReview ? `cw review ${project || '<project>'} ${quote(task.trim() || '<pr>')}`
    : `cw work ${project || '<project>'} ${!task.trim() ? '<task>' : quote(inferTask(task)?.kind === 'name' ? slugOf(task) : task.trim())}`

  return (
    <Drawer title={TITLES[type]} onClose={onClose}>
      <TypeSegmented fill />
      <p style={{ fontSize: '12.5px', color: 'var(--ink-2)', lineHeight: 1.5 }}>{HELP[type]}</p>

      {!isGeneral && (
        <div class="flex flex-col" style={{ gap: '5px' }}>
          <Field label={NAME_LABEL[type]}>
            <div class="relative">
              <input
                class="field w-full"
                style={{ ...fieldStyle, fontSize: '14px', paddingRight: isLoop ? FIELD_MIC_PAD : undefined }}
                placeholder={NAME_HINT[type]}
                value={task}
                ref={nameRef}
                onInput={(e) => {
                  const value = (e.target as HTMLInputElement).value
                  // a loop prompt is free text, so typing it keeps the loop pick
                  if (isLoop) startInput.value = value
                  else setStartInput(value)
                }}
                onKeyDown={(e) => { if (e.key === 'Enter') void handleStart() }}
              />
              {/* a loop has no description, so its prompt takes the dictation */}
              {isLoop && (
                <FieldVoice target="the prompt" onText={(text) => { startInput.value = appendText(startInput.value, text) }} />
              )}
            </div>
          </Field>
          {!isLoop && <InferenceLine ctx={{ type, project, account: selectedAccount, harness }} size="sm" />}
        </div>
      )}

      <div class="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
        <Field label="Account">
          <select class="field" value={selectedAccount} onChange={(e) => { const v = (e.target as HTMLSelectElement).value; handleAccountChange(v); startAccount.value = v }}>
            {accountList.map(a => <option key={a} value={a}>{a}</option>)}
          </select>
        </Field>
        <Field plain label={isGeneral ? 'Project · optional' : 'Project'}>
          <Combobox
            label="Project"
            size="md"
            width="100%"
            value={project}
            placeholder={isGeneral ? 'No project' : 'Choose…'}
            onChange={(v) => { setProject(v); startProject.value = v }}
            options={[...(isGeneral ? [{ value: '', label: 'No project' }] : []), ...projectOptions(projects, accountList, filteredProjectNames)]}
          />
        </Field>
      </div>

      {isLoop && (
        <Field label="Interval · optional">
          <input
            class="field mono"
            style={{ ...fieldStyle, borderColor: loopIntervalValid ? undefined : 'var(--red)' }}
            value={loopInterval}
            placeholder="auto — Claude decides the pace"
            onInput={(e) => setLoopInterval((e.target as HTMLInputElement).value)}
          />
          {!loopIntervalValid && <span style={{ fontSize: '12px', color: 'var(--red)' }}>Use forms like 30s, 5m, 2h — or leave it empty to self-pace</span>}
        </Field>
      )}

      {type === 'dev' && project && (
        <Field plain label="Base branch · optional">
          <BranchInput project={project} label="Base branch" value={base} onInput={setBase} placeholder={`Empty starts from ${baseHint(projectBase)}`} />
        </Field>
      )}

      {(type === 'dev' || isReview) && (
        <Field label="Description (optional)">
          <VoiceTextarea rows={3} style={fieldStyle} placeholder="Context the agent reads first…" target="the description" value={description} onValue={setDescription} />
        </Field>
      )}

      {profiles.length > 0 && (
        <Field plain label="Agent">
          <div class="flex flex-wrap" style={{ gap: '6px' }} role="group" aria-label="Agent profiles">
            {profiles.map((p) => {
              const on = harness === p.harness && model === (p.model ?? '')
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={on}
                  title={profileSummary(p)}
                  class="cursor-pointer"
                  style={{ padding: '5px 10px', borderRadius: '999px', fontSize: '12.5px', border: `1px solid ${on ? 'var(--ink)' : 'var(--hair)'}`, background: on ? 'var(--elev)' : 'var(--card)', color: 'var(--ink)' }}
                  onClick={() => choose(p.harness, p.model ?? '')}
                >
                  <span class="inline-flex items-center" style={{ gap: '6px' }}><Dot size={7} color={getHarnessStyle(p.harness).color} />{p.name}</span>
                </button>
              )
            })}
          </div>
        </Field>
      )}

      {doctor && (
        <HarnessPicker
          doctor={doctor}
          account={selectedAccount}
          value={harness}
          defaultHarness={defaultHarness}
          isLoop={isLoop}
          onChange={(h) => choose(h)}
          onOpenAccounts={onOpenAccounts}
        />
      )}

      {harness === 'claude' && selectedAccount && (
        <ClaudeTools project={project} account={selectedAccount} disabled={disabledMcps} onChange={setDisabledMcps} />
      )}

      {showModel && (
        <div class="grid" style={{ gridTemplateColumns: type === 'dev' ? '1fr 1fr' : '1fr', gap: '10px' }}>
          <div class="flex flex-col min-w-0" style={{ gap: '5px' }}>
              <span style={labelStyle}>Model</span>
              <ModelPicker size="md" width="100%" account={selectedAccount} harness={harness} accountModel={cell?.model ?? null} value={model} onChange={setModel} />
          </div>
          {type === 'dev' && (
            <div class="flex flex-col min-w-0" style={{ gap: '5px' }}>
              <span style={labelStyle}>Workflow</span>
              <Tabs fill size="sm" label="Workflow" tabs={WORKFLOWS} active={workflow} onChange={setWorkflow} />
            </div>
          )}
        </div>
      )}

      {canSkipPermissions && (
        <div class="flex items-center" style={{ gap: '10px', padding: '10px 12px', borderRadius: '12px', background: 'var(--card)', border: '1px solid var(--hair)', boxShadow: 'var(--shadow-s)' }}>
          <span class="flex-1" style={{ fontSize: '13px' }}>
            Bypass permissions <span class="mono" style={{ fontSize: '11px', color: 'var(--ink-3)' }}>--skip-permissions</span>
          </span>
          <ToggleSwitch checked={skipPermissions} onChange={setSkipPermissions} label="Bypass permissions" />
        </div>
      )}

      {missingToken && (
        <p style={{ fontSize: '12.5px', padding: '10px 12px', borderRadius: '12px', background: soft('--orange'), color: 'var(--ink)' }}>
          {harnessName} has no MCP and CW has no {ticketSource === 'linear' ? 'LINEAR_API_KEY' : 'NOTION_TOKEN'}, so
          the ticket will not reach TASK_NOTES.md. The task still starts, without the ticket.
        </p>
      )}

      <ActionButton
        label={starting ? 'Starting…' : isGeneral ? 'Launch session' : isLoop ? 'Start loop' : isReview ? 'Start review' : 'Start task'}
        variant="primary"
        size="lg"
        block
        loading={starting}
        disabled={disabled}
        onClick={handleStart}
      />
      {harnessBlocked && <p style={{ fontSize: '12px', color: 'var(--red)', textAlign: 'center' }}>{harnessBlocked}</p>}
      <p class="mono" style={{ fontSize: '11.5px', color: 'var(--ink-3)', textAlign: 'center', overflowWrap: 'anywhere' }}>{command}</p>
    </Drawer>
  )
}
