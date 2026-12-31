import { fullTitle } from '../config/words.js'
import { effect } from '@preact/signals'
import type { CWSession } from '@forge-dev/core'
import { showToast } from '@forge-dev/ui'
import { requestJson } from '../config/api.js'
import { docTitle } from '../config/lane.js'
import { modulePage } from '../config/pages.js'
import { settledText } from '../config/review.js'
import { stateLabel } from '../config/types.js'
import { watchAutoApproves } from '../hooks/useAutoApprove.js'
import { loadEditors } from '../hooks/useEditors.js'
import { loadForgeVersion } from '../hooks/useForgeVersion.js'
import { loadHarnesses } from '../hooks/useHarnesses.js'
import { watchInfra } from '../hooks/useInfra.js'
import { loadAgents } from '../hooks/useModels.js'
import { modules, watchModules } from '../hooks/useModules.js'
import { watchModuleNotifications } from '../hooks/useModuleNotifications.js'
import { activeSessionKey, watchSessionStates } from '../hooks/useSessionStates.js'
import { onUpdateCountsRise, watchUpdateCounts } from '../hooks/useSessionUpdates.js'
import { loadSkills } from '../hooks/useSkills.js'
import { loadReviewState } from '../hooks/useTaskReview.js'
import { watchUsage } from '../hooks/useUsage.js'
import { begin, openSession, startFrom } from './actions.js'
import { projectMap, sessionOf, sessions, needs, loadSpaces, startLive, pathOf } from './live.js'
import { pageRequest, sessionRequest, startRequest } from './moduleNav.js'
import { go, openId, setPane, startNav, toPage, toSession } from './nav.js'
import { notify } from './notifications.js'

// What the console listens to for as long as it is open.

const seen = (id: string) => document.visibilityState === 'visible' && id === openId.value

async function notifyAbout(id: string, says: string, tag: string, open = () => go(toSession(id))): Promise<void> {
  // one started elsewhere while this window was hidden
  if (!sessionOf(id)) await loadSpaces()
  const s = sessionOf(id)
  if (s) notify(`${fullTitle(s)}: ${says}`, s.project, tag, open)
}

async function openRequested(project: string, sessionDir: string): Promise<void> {
  const id = `${project}::${sessionDir}`
  if (sessionOf(id)) return go(toSession(id))
  // one a module just started: the server knows it before CW lists it
  try {
    openSession(await requestJson<CWSession>('GET', `/api/cw/session/${pathOf(id)}`))
  } catch {
    showToast('That session is not in the list (yet)', 'error')
  }
}

// a module's start goes the composer's way; what keeps it from starting is left there to fix
async function startRequested(project: string, task: string): Promise<void> {
  const account = projectMap.value[project]?.account ?? ''
  try {
    go(toSession(await begin({ text: task, kind: 'dev', asks: true }, project, account)))
  } catch (err) {
    startFrom(project, { text: task, kind: 'dev' })
    showToast(err instanceof Error ? err.message : 'It did not start', 'error')
  }
}

// runs once: the console never unmounts
export function watchEverything(): void {
  void loadHarnesses()
  void loadAgents()
  void loadEditors()
  loadForgeVersion().catch(() => {})
  loadSkills().catch(() => {})
  watchInfra()
  startNav()
  void startLive()
  watchUsage()
  watchUpdateCounts()
  watchModules()
  watchSessionStates((id, entry) => { if (!seen(id)) void notifyAbout(id, stateLabel(entry).toLowerCase(), id) })
  onUpdateCountsRise((id, count) => {
    if (seen(id)) return
    void notifyAbout(id, `${count} update${count === 1 ? '' : 's'} on its ticket or pull requests`, `updates:${id}`, () => {
      go(toSession(id))
      setPane(id, { name: 'updates', open: true })
    })
  })
  watchAutoApproves((id, view) => {
    const s = sessionOf(id)
    if (!s) return
    if (view.state === 'approved') void loadReviewState(s.cw, true)
    if (document.visibilityState === 'visible') showToast(`${fullTitle(s)}: ${settledText(view)}`, view.state === 'approved' ? 'success' : 'info')
    else void notifyAbout(id, settledText(view), `auto-approve:${id}`)
  })
  watchModuleNotifications((n) => {
    const name = modules.value.find(m => m.id === n.moduleId)?.displayName ?? n.moduleId
    notify(`${name}: ${n.title}`, n.body ?? '', `module:${n.moduleId}:${n.key}`, () => go(toPage(modulePage(n.moduleId))))
  })
  effect(() => { activeSessionKey.value = openId.value })
  effect(() => { document.title = docTitle(sessions.value.filter(needs).length) })
  sessionRequest.subscribe((r) => { if (r) void openRequested(r.project, r.sessionDir) })
  startRequest.subscribe((r) => { if (r) void startRequested(r.project, r.task) })
  pageRequest.subscribe((r) => { if (r) go(toPage(modulePage(r.moduleId))) })
}
