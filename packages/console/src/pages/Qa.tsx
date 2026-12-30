import { type FunctionComponent } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { EmptyState } from '@forge-dev/ui'
import { escalations } from '@forge-dev/mod-qa/panels'
import { PageHeader } from '../components/PageHeader.js'
import type { ProjectMap } from '../config/quickStart.js'

const STORAGE_KEY = 'forge.qa.project'
const MODULE_ID = 'mod-qa'

function remembered(): string {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? ''
  } catch {
    return ''
  }
}

export const Qa: FunctionComponent<{ projects: ProjectMap; preferred?: string }> = ({ projects, preferred }) => {
  const names = Object.keys(projects).sort()
  const pick = (want: string) => (names.includes(want) ? want : names[0] ?? '')
  const [project, setProject] = useState(() => pick(preferred || remembered()))

  useEffect(() => {
    if (!names.includes(project)) setProject(pick(preferred || remembered()))
  }, [names.join('\n'), preferred])

  const choose = (name: string) => {
    setProject(name)
    try {
      localStorage.setItem(STORAGE_KEY, name)
    } catch {
      // without storage only the last pick is forgotten
    }
  }

  const Panel = escalations.component
  return (
    <div class="flex flex-col min-h-full">
      <PageHeader title="QA" subtitle="Pull requests that qa-pilot left to a person, with what you need to decide">
        {names.length > 0 && (
          <label class="inline-flex items-center gap-2" style={{ fontSize: '13px', color: 'var(--ink-2)' }}>
            Project
            <select class="field" value={project} onChange={(e) => choose((e.target as HTMLSelectElement).value)} style={{ minWidth: '160px' }}>
              {names.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        )}
      </PageHeader>
      <div class="o-pg-col">
        {names.length === 0 ? (
          <EmptyState icon="i-lucide-folder-search" title="No projects yet" description="Add a project to see its pull requests that need a person." />
        ) : (
          <Panel key={project} moduleId={MODULE_ID} projectId={null} cwProject={project} />
        )}
      </div>
    </div>
  )
}
