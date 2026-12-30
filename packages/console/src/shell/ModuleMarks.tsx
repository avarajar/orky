import { type FunctionComponent } from 'preact'
import type { ModuleStatus } from '@forge-dev/sdk'
import { moduleWarning } from '../hooks/useModules.js'
import { moduleCounts } from '../hooks/useModuleNotifications.js'

// how a module reads in the sidebar and the Pages menu
export const moduleOff = (m: ModuleStatus): boolean => m.state !== 'enabled'
export const moduleNote = (m: ModuleStatus): string | undefined =>
  moduleOff(m) ? `${m.displayName} is off: ${m.reason ?? ''}` : moduleWarning(m) ?? undefined

export const ModuleMarks: FunctionComponent<{ m: ModuleStatus }> = ({ m }) => {
  const c = moduleCounts.value[m.id]
  return (
    <>
      {!moduleOff(m) && moduleWarning(m) && <span class="o-tag o-t--orange">Look</span>}
      {c && c.attention + c.badge > 0 && <span class="o-cnt" aria-label={c.attention ? `${c.attention} need you` : `${c.badge} new`}>{c.attention || c.badge}</span>}
    </>
  )
}
