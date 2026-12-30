import { type FunctionComponent } from 'preact'
import { useCallback, useEffect, useState } from 'preact/hooks'
import { ActionButton, EmptyState, Modal, showToast } from '@forge-dev/ui'
import type { CWSession, LiveframeFrame, LiveframeStatus } from '@forge-dev/core'
import { PageHeader } from '../components/PageHeader.js'
import { Field } from '../components/Field.js'
import { errorText, postJson } from '../config/api.js'

interface PrototypesProps {
  accounts: string[]
  onOpenSession: (session: CWSession) => void
}

const inputValue = (e: Event) => (e.target as HTMLInputElement).value

export const Prototypes: FunctionComponent<PrototypesProps> = ({ accounts, onOpenSession }) => {
  const [status, setStatus] = useState<LiveframeStatus | null>(null)
  const [frames, setFrames] = useState<LiveframeFrame[] | null>(null)
  const [project, setProject] = useState('')
  const [name, setName] = useState('')
  const [target, setTarget] = useState('')
  const [pushing, setPushing] = useState<LiveframeFrame | null>(null)
  const [pushNote, setPushNote] = useState('')

  const load = useCallback(async () => {
    try {
      const list = await (await fetch('/api/liveframe/frames')).json() as LiveframeFrame[]
      setFrames(list)
    } catch {
      setFrames([])
    }
  }, [])

  useEffect(() => {
    void load()
    fetch('/api/liveframe/status').then(r => r.json() as Promise<LiveframeStatus>).then(setStatus).catch(() => {})
  }, [load])

  const openAgent = async (frame: LiveframeFrame) => {
    if (!status) return
    try {
      const result = await postJson<{ session: CWSession }>('/api/cw/start', {
        type: 'general', account: status.account, directory: frame.dir, task: `Liveframe: ${frame.project}/${frame.frame}`,
      })
      onOpenSession(result.session)
    } catch (err) {
      showToast(errorText(err), 'error')
    }
  }

  const adopt = async (request: Promise<LiveframeFrame>, done: string) => {
    try {
      const frame = await request
      showToast(done, 'success')
      void load()
      await openAgent(frame)
      return true
    } catch (err) {
      showToast(errorText(err), 'error')
      return false
    }
  }

  const create = async () => {
    if (await adopt(postJson<LiveframeFrame>('/api/liveframe/frames', { project, name }), `Frame "${name}" created`)) setName('')
  }

  const pull = async () => {
    if (await adopt(postJson<LiveframeFrame>('/api/liveframe/pull', { target }), `Pulled ${target}`)) setTarget('')
  }

  const push = async () => {
    if (!pushing) return
    try {
      const { url } = await postJson<{ url: string }>(`/api/liveframe/frames/${pushing.project}/${pushing.frame}/push`, { note: pushNote })
      showToast(`Published: ${url}`, 'success')
      setPushing(null)
    } catch (err) {
      showToast(errorText(err), 'error')
    }
  }

  const missingAccount = status !== null && !accounts.includes(status.account)
  const ready = status?.installed !== false && !missingAccount
  const byProject = (frames ?? []).reduce<Record<string, LiveframeFrame[]>>((groups, f) => {
    (groups[f.project] ??= []).push(f)
    return groups
  }, {})

  return (
    <>
      <PageHeader title="Prototypes" subtitle={status ? `Liveframe frames in ${status.root} · agents run on ${status.account}` : 'Liveframe frames'}>
        {status && (
          <a class="ui-btn" style={{ textDecoration: 'none' }} href={status.api} target="_blank" rel="noopener noreferrer">
            Liveframe gallery <span class="i-lucide-external-link" aria-hidden="true" style={{ width: '12px', height: '12px' }} />
          </a>
        )}
        <ActionButton label="Refresh" variant="secondary" onClick={load} />
      </PageHeader>

      <div class="o-pg-col">
        {status && !status.installed && (
          <p class="o-pg-note o-pg-red">
            The Liveframe CLI is not installed. Run <code>npm i -g {status.api}/cli.tgz</code>, then <code>lf login</code>.
          </p>
        )}
        {missingAccount && (
          <p class="o-pg-note o-pg-red">Liveframe agents run on the CW account <code>{status?.account}</code>, which does not exist here. Add it in Accounts or set <code>FORGE_LIVEFRAME_ACCOUNT</code>.</p>
        )}
        {status?.installed && !status.signedIn && (
          <p class="o-pg-note o-pg-orange">Liveframe is not signed in on this machine. Run <code>lf login</code> in a terminal.</p>
        )}

        <section class="o-pg-two">
          <div class="o-pg-set flex flex-col" style={{ gap: '14px' }}>
            <div>
              <h2 class="o-pg-h">New prototype</h2>
              <p class="o-pg-p">Scaffolds a frame with <code>lf new</code> and opens an agent in it. The frame's CLAUDE.md teaches the agent Liveframe's conventions and <code>lf push</code>.</p>
            </div>
            <Field label="Liveframe project · created if missing">
              <input type="text" class="field" value={project} placeholder="Garden shop" onInput={(e) => setProject(inputValue(e))} />
            </Field>
            <Field label="Frame name">
              <input type="text" class="field" value={name} placeholder="Checkout ideas" onInput={(e) => setName(inputValue(e))} />
            </Field>
            <div class="flex justify-end">
              <ActionButton label="Create and open agent" variant="primary" size="sm" disabled={!ready || !project.trim() || !name.trim()} onClick={create} />
            </div>
          </div>

          <div class="o-pg-set flex flex-col" style={{ gap: '14px' }}>
            <div>
              <h2 class="o-pg-h">Continue a frame</h2>
              <p class="o-pg-p">Pulls an existing frame's latest source with <code>lf pull</code> and opens an agent in it.</p>
            </div>
            <Field label="project/frame">
              <input type="text" class="field" value={target} placeholder="garden-shop/checkout" onInput={(e) => setTarget(inputValue(e))} />
            </Field>
            <div class="flex justify-end">
              <ActionButton label="Pull and open agent" variant="secondary" size="sm" disabled={!ready || !target.includes('/')} onClick={pull} />
            </div>
          </div>
        </section>

        {frames && frames.length === 0 && (
          <EmptyState icon="i-lucide-frame" title="No frames yet" description="Frames you create or pull here live on this machine, one folder per frame." />
        )}

        {Object.entries(byProject).map(([projectSlug, list]) => (
          <section key={projectSlug} class="o-pg-sect">
            <div class="o-pg-hd"><h2 class="o-pg-h">{projectSlug}</h2></div>
            <div class="o-pg-set o-pg-rows">
            {list.map(frame => (
              <div key={frame.dir} class="o-pg-row">
                <div class="o-pg-t"><b>{frame.frame}</b><small>{frame.kind} · {frame.branch} · {frame.dir}</small></div>
                <a class="ui-btn ui-btn-sm" style={{ textDecoration: 'none' }} href={frame.url} target="_blank" rel="noopener noreferrer">
                  Live <span class="i-lucide-external-link" aria-hidden="true" style={{ width: '12px', height: '12px' }} />
                </a>
                <ActionButton label="Push" variant="secondary" size="sm" disabled={!ready} onClick={() => { setPushNote(''); setPushing(frame) }} />
                <ActionButton label="Open agent" variant="secondary" size="sm" disabled={!status || missingAccount} onClick={() => openAgent(frame)} />
              </div>
            ))}
            </div>
          </section>
        ))}
      </div>

      <Modal open={pushing !== null} title={`Push ${pushing?.project}/${pushing?.frame}`} onClose={() => setPushing(null)}>
        <div class="space-y-4">
          <p class="o-pg-p">Builds the frame and deploys it as a new version with <code>lf push</code>.</p>
          <Field label="What changed · optional">
            <input type="text" class="field" value={pushNote} placeholder="wallet-first layout" onInput={(e) => setPushNote(inputValue(e))} />
          </Field>
          <div class="flex justify-end pt-1">
            <ActionButton label="Push" variant="primary" onClick={push} />
          </div>
        </div>
      </Modal>
    </>
  )
}
