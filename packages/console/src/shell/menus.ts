import { copyText } from '../config/api.js'
import { accounts, sessionsIn, type ProjectView, type SessionView } from '../state/live.js'
import { dialog, focusComposer, go, toProject, toSession, type Dialog, type MenuItem } from '../state/nav.js'
import { repositories } from '../state/actions.js'
import { showSessionsOf } from '../state/filters.js'

type Items = Array<MenuItem | 'line'>

// a project's own remote, else the repository one of its pull requests lives in
export const repositoryOf = (p: ProjectView): string | null =>
  repositories.value[p.id] ?? sessionsIn(p.id).flatMap(s => s.prs)[0]?.url.split('/pull/')[0] ?? null

// the same choices by the three dots and by a right click
export function openActions(e: MouseEvent, label: string, items: Items): void {
  e.preventDefault()
  e.stopPropagation()
  const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
  const dots = e.type === 'click'
  dialog.value = { type: 'actions', label, items, x: dots ? box.left : e.clientX, y: dots ? box.bottom + 4 : e.clientY } satisfies Dialog
}

export function projectItems(p: ProjectView): Items {
  const repository = repositoryOf(p)
  const setup = (part?: 'base' | 'move' | 'remove') => () => { dialog.value = { type: 'setup', project: p.id, part } }
  const items: Items = [
    { icon: 'plus', label: 'New session', run: () => go(toProject(p.id), { then: focusComposer }) },
    { icon: 'all', label: 'See its sessions', run: () => showSessionsOf(p.id) },
  ]
  if (!p.registered) return items
  items.push('line')
  if (repository) items.push({ icon: 'copy', label: 'Copy repository link', run: () => copyText(repository, 'Repository link') })
  if (p.folder) items.push({ icon: 'copy', label: 'Copy folder path', run: () => copyText(p.folder, 'Folder path') })
  items.push('line',
    { icon: 'gear', label: 'Project settings', run: setup() },
    { icon: 'branch', label: 'Base branch', run: setup('base') },
    { icon: 'file', label: 'Start instructions', run: () => { dialog.value = { type: 'instructions', kind: 'project', name: p.id } } })
  if (accounts.value.length > 1) items.push({ icon: 'accounts', label: 'Move to another account', run: setup('move') })
  items.push('line', { icon: 'x', label: 'Remove project', run: setup('remove'), danger: true })
  return items
}

export function sessionItems(s: SessionView): Items {
  const items: Items = [{ icon: 'talk', label: 'Open', run: () => go(toSession(s.id)) }]
  if (s.branch) items.push({ icon: 'copy', label: 'Copy branch name', run: () => copyText(s.branch!, 'Branch name') })
  if (s.cw.worktree) items.push({ icon: 'copy', label: 'Copy folder path', run: () => copyText(s.cw.worktree, 'Folder path') })
  if (!s.archived && s.kind !== 'login') items.push('line', { icon: 'check', label: 'Mark as done', run: () => { dialog.value = { type: 'done', id: s.id } } })
  return items
}

