import { type FunctionComponent } from 'preact'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { ActionButton, EmptyState, Modal, showToast } from '@forge-dev/ui'
import type { ModuleStatus, PanelConfig, PanelProps } from '@forge-dev/sdk'
import { PageHeader } from '../components/PageHeader.js'
import { modules, moduleWarning, refreshModules } from '../hooks/useModules.js'
import { markModuleSeen, moduleCounts } from '../hooks/useModuleNotifications.js'
import { createPanelClient, importPanel } from '../config/moduleClient.js'
import { ErrorBoundary } from '../components/ErrorBoundary.js'
import { ModuleSettings } from '../components/ModuleSettings.js'
import { errorText, requestJson } from '../config/api.js'

interface Props {
  moduleId: string
  cwProject: string | null
  onBack: () => void
}

const ViewError: FunctionComponent<{ title: string; message: string; onReload: () => void }> = ({ title, message, onReload }) => (
  <div class="o-pg-col o-pg-wide"><div role="alert" class="o-pg-note o-pg-red">
    <div class="o-pg-h">{title}</div>
    <pre class="mono" style={{ marginTop: '8px', fontSize: '12px', color: 'var(--ink-2)', whiteSpace: 'pre-wrap' }}>{message}</pre>
    <div style={{ marginTop: '12px' }}><ActionButton label="Reload view" variant="secondary" size="sm" onClick={onReload} /></div>
  </div></div>
)

// settings stay in Forge's database, so installing the module again brings them back
const RemoveModule: FunctionComponent<{ status: ModuleStatus; onClose: () => void; onRemoved: () => void }> = ({ status, onClose, onRemoved }) => {
  const [busy, setBusy] = useState(false)
  const remove = async () => {
    setBusy(true)
    try {
      modules.value = await requestJson<ModuleStatus[]>('DELETE', `/api/modules/${encodeURIComponent(status.id)}`)
      showToast(`Removed ${status.displayName}`, 'success')
      onRemoved()
    } catch (err) {
      showToast(errorText(err), 'error')
      setBusy(false)
    }
  }
  return (
    <Modal
      open
      title={`Remove ${status.displayName}?`}
      onClose={onClose}
      footer={
        <>
          <span class="flex-1" />
          <ActionButton label="Cancel" variant="secondary" onClick={onClose} />
          <ActionButton label="Remove" variant="destructive" loading={busy} onClick={remove} />
        </>
      }
    >
      <p class="o-pg-p">
        Orky uninstalls <span class="mono">{status.name}</span> and stops it now. Its settings stay saved, so installing it again brings them back.
      </p>
    </Modal>
  )
}

export const ModuleView: FunctionComponent<Props> = ({ moduleId, cwProject, onBack }) => {
  const status = modules.value.find(m => m.id === moduleId)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [panel, setPanel] = useState<{ version: string; config?: PanelConfig; error?: string } | null>(null)
  const [attempt, setAttempt] = useState(0)
  // a removed module keeps the name it had while it was loaded
  const lastName = useRef(moduleId)
  if (status) lastName.current = status.displayName
  const name = lastName.current
  const client = useMemo(() => createPanelClient(moduleId, () => lastName.current, () => setSettingsOpen(true)), [moduleId])
  const version = status?.state === 'enabled' ? status.view?.version : undefined

  const unseen = moduleCounts.value[moduleId]?.attention ?? 0
  useEffect(() => { if (unseen > 0) void markModuleSeen(moduleId) }, [moduleId, unseen])

  useEffect(() => {
    if (!status || !version) return
    let live = true
    importPanel(status.view!.url, status.view!.version).then(
      config => { if (live) setPanel({ version, config }) },
      (err: Error) => { if (live) setPanel({ version, error: err.message }) },
    )
    return () => { live = false }
  }, [moduleId, version, attempt])

  const warning = status ? moduleWarning(status) : null

  const header = (
    <PageHeader wide title={status?.view?.title ?? name} subtitle={status ? `${status.name} ${status.version}` : undefined}>
      {warning && <span class="inline-flex items-center min-w-0" title={warning} style={{ gap: '6px', maxWidth: '320px', fontSize: '13px', color: 'var(--orange)' }}><span class="i-lucide-triangle-alert shrink-0" aria-hidden="true" /><span class="truncate">{warning}</span></span>}
      {((status?.settingsSchema && Object.keys(status.settingsSchema).length > 0) || status?.banner) && (
        <ActionButton label="Settings" icon="i-lucide-settings" variant="secondary" onClick={() => setSettingsOpen(true)} />
      )}
      {status?.removable && (
        <ActionButton label="Remove" icon="i-lucide-trash-2" variant="secondary" onClick={() => setRemoving(true)} />
      )}
      {removing && status && <RemoveModule status={status} onClose={() => setRemoving(false)} onRemoved={onBack} />}
    </PageHeader>
  )

  if (!status) {
    return (
      <div>
        {header}
        <div class="o-pg-col o-pg-wide">
          <EmptyState icon="i-lucide-package-x" title={`${name} was removed`} description="The module is no longer installed." action={{ label: 'Go home', onClick: onBack }} />
        </div>
      </div>
    )
  }

  if (status.state !== 'enabled') {
    return (
      <div>
        {header}
        <ViewError title={`${name} is disabled`} message={status.reason ?? 'No reason given'} onReload={() => { void refreshModules() }} />
      </div>
    )
  }

  const current = panel && panel.version === version ? panel : null
  const Panel = current?.config?.component as FunctionComponent<PanelProps> | undefined
  return (
    <div>
      {header}
      {current?.error ? (
        <ViewError title={`${name}'s view did not load`} message={current.error} onReload={() => setAttempt(a => a + 1)} />
      ) : Panel ? (
        <ErrorBoundary key={`${version}-${attempt}`} fallback={error => <ViewError title={`${name}'s view crashed`} message={error.message} onReload={() => setAttempt(a => a + 1)} />}>
          <div class="o-pg-mod"><Panel moduleId={moduleId} projectId={null} cwProject={cwProject} forge={client} /></div>
        </ErrorBoundary>
      ) : (
        <div class="o-pg-col o-pg-wide"><p class="o-pg-p" role="status">Loading {name}</p></div>
      )}
      {settingsOpen && (status.settingsSchema || status.banner) && (
        <ModuleSettings moduleId={moduleId} displayName={name} schema={status.settingsSchema ?? {}} banner={status.banner} onClose={() => setSettingsOpen(false)} onSaved={() => { void client.reloadSettings(); void refreshModules() }} />
      )}
    </div>
  )
}
