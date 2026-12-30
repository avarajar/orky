import { type FunctionComponent } from 'preact'
import { modules } from '../hooks/useModules.js'
import { pageLabel } from '../config/pages.js'
import { Accounts } from '../pages/Accounts.js'
import { Agents } from '../pages/Agents.js'
import { Infra } from '../pages/Infra.js'
import { Memory } from '../pages/Memory.js'
import { ModuleView } from '../pages/ModuleView.js'
import { Phone } from '../pages/Phone.js'
import { Prototypes } from '../pages/Prototypes.js'
import { Qa } from '../pages/Qa.js'
import { Skills } from '../pages/Skills.js'
import { createSkill, proposeSkill, runSkill } from '../state/skillStarts.js'
import { accounts, loadAccounts, loadProjects, projectMap, spaces } from '../state/live.js'
import { go, HOME, lastProject, toSession } from '../state/nav.js'
import { openSession } from '../state/actions.js'
import { Sheet } from './pieces.js'

// Accounts, Skills and the rest, inside a sheet

const Page: FunctionComponent<{ id: string }> = ({ id }) => {
  const project = lastProject.value
  if (id.startsWith('module:')) return <ModuleView key={id} moduleId={id.slice('module:'.length)} cwProject={project} onBack={() => go(HOME)} />
  switch (id) {
    case 'agents': return <Agents accounts={accounts.value} />
    case 'skills': return <Skills accounts={accounts.value} projects={projectMap.value} onCreateWithAI={createSkill} onRunSkill={runSkill} onProposeSkill={proposeSkill} />
    case 'prototypes': return <Prototypes accounts={accounts.value} onOpenSession={openSession} />
    case 'qa': return <Qa projects={projectMap.value} preferred={project ?? undefined} />
    case 'memory': return <Memory project={project} onProject={(next) => { lastProject.value = next }} />
    case 'infra': return <Infra sessions={spaces.value} onOpenSession={(p, dir) => go(toSession(`${p}::${dir}`))} />
    case 'phone': return <Phone />
    default: return <Accounts projects={projectMap.value} onOpenSession={openSession} onAccountsChanged={() => { void loadAccounts(); void loadProjects() }} />
  }
}

export const PageView: FunctionComponent<{ id: string }> = ({ id }) => {
  const label = pageLabel(id, modules.value)
  return (
    <main class="o-view o-pages" tabIndex={-1} aria-label={label}>
      <Sheet scroll={`page ${id}`} title={label}><Page id={id} /></Sheet>
    </main>
  )
}
