import { type FunctionComponent } from 'preact'
import { useEffect, useMemo, useState } from 'preact/hooks'
import type { ModuleStatus, PanelConfig, PanelProps } from '@forge-dev/sdk'
import { modules } from '../hooks/useModules.js'
import { ErrorBoundary } from './ErrorBoundary.js'
import { createPanelClient, importPanel } from '../config/moduleClient.js'

const BannerError: FunctionComponent<{ name: string; message: string }> = ({ name, message }) => (
  <p class="o-stop" role="status">{name} did not load its banner: {message}</p>
)

const Banner: FunctionComponent<{ status: ModuleStatus; banner: { url: string; version: number } }> = ({ status, banner }) => {
  const [loaded, setLoaded] = useState<{ version: number; config?: PanelConfig; error?: string } | null>(null)
  const client = useMemo(() => createPanelClient(status.id, () => status.displayName, () => {}), [status.id])

  useEffect(() => {
    let live = true
    importPanel(banner.url, banner.version).then(
      config => { if (live) setLoaded({ version: banner.version, config }) },
      (err: Error) => { if (live) setLoaded({ version: banner.version, error: err.message }) },
    )
    return () => { live = false }
  }, [banner.url, banner.version])

  if (!loaded || loaded.version !== banner.version) return null
  if (loaded.error) return <BannerError name={status.displayName} message={loaded.error} />
  const Panel = loaded.config?.component as FunctionComponent<PanelProps> | undefined
  if (!Panel) return null
  return (
    <ErrorBoundary key={banner.version} fallback={error => <BannerError name={status.displayName} message={error.message} />}>
      <Panel moduleId={status.id} projectId={null} cwProject={null} forge={client} />
    </ErrorBoundary>
  )
}

// every enabled module that declares a banner renders it at the end of Home
export const ModuleBanners: FunctionComponent = () => {
  const withBanner = modules.value.filter(m => m.state === 'enabled' && m.banner?.enabled)
  if (withBanner.length === 0) return null
  return (
    <>
      {withBanner.map(m => <Banner key={m.id} status={m} banner={m.banner!} />)}
    </>
  )
}
