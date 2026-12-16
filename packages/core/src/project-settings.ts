import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { CWReader } from './cw-reader.js'
import type { Runner } from './task-review.js'
import { resolveStartBase } from './git-branches.js'

// Orky's own settings for a CW project, in <dataDir>/project-settings.json: for now the branch its tasks start from

export interface ProjectSetting { baseBranch: string | null }

export class ProjectSettings {
  constructor(private file: string) {}

  private read(): Record<string, { baseBranch?: string }> {
    try {
      const raw = JSON.parse(readFileSync(this.file, 'utf-8')) as unknown
      return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, { baseBranch?: string }> : {}
    } catch {
      return {}
    }
  }

  get(project: string): ProjectSetting {
    const base = this.read()[project]?.baseBranch
    return { baseBranch: typeof base === 'string' && base ? base : null }
  }

  set(project: string, setting: ProjectSetting): ProjectSetting {
    const all = this.read()
    if (setting.baseBranch) all[project] = { ...all[project], baseBranch: setting.baseBranch }
    else delete all[project]
    mkdirSync(dirname(this.file), { recursive: true })
    writeFileSync(this.file, JSON.stringify(all, null, 2))
    return this.get(project)
  }
}

// the start's base: a task's own pick, else the project's setting, checked against the project clone's origin refs
export function startBaseResolver(reader: CWReader, settings: ProjectSettings, run: Runner) {
  return async (project: string, requested?: string): Promise<{ base: string | null } | { error: string }> => {
    const path = reader.getProjects()[project]?.path
    const saved = settings.get(project).baseBranch
    if (!path) return requested?.trim() || saved ? { error: `Unknown project ${project}` } : { base: null }
    return resolveStartBase(run, path, requested, saved)
  }
}
