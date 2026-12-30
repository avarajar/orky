import type { ModuleStatus } from '@forge-dev/sdk'
import type { IconName } from '../shell/Icon.js'

export type BuiltinPage = 'accounts' | 'agents' | 'skills' | 'prototypes' | 'qa' | 'memory' | 'infra' | 'phone'

export const PAGES: Array<{ id: BuiltinPage; label: string; icon: IconName; about: string }> = [
  { id: 'accounts', label: 'Accounts', icon: 'accounts', about: 'Sign in, limits and what each one runs' },
  { id: 'agents', label: 'Agents', icon: 'agents', about: 'Which agent and model each kind starts on' },
  { id: 'skills', label: 'Skills', icon: 'skills', about: 'Skills and plugins of every account' },
  { id: 'prototypes', label: 'Prototypes', icon: 'prototypes', about: 'Liveframe frames on this Mac' },
  { id: 'qa', label: 'QA', icon: 'qa', about: 'Pull requests that need a person' },
  { id: 'memory', label: 'Memory', icon: 'memory', about: 'What your brains keep' },
  { id: 'infra', label: 'Infra', icon: 'infra', about: 'Docker: what runs and what can go' },
  { id: 'phone', label: 'Phone', icon: 'phone', about: 'Orky on your phone' },
]

export const modulePage = (id: string): string => `module:${id}`

export function pageLabel(id: string, modules: ModuleStatus[]): string {
  if (id.startsWith('module:')) return modules.find(m => modulePage(m.id) === id)?.displayName ?? 'Module'
  return PAGES.find(p => p.id === id)?.label ?? 'Page'
}
