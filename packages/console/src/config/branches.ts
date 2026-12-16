// The branch a task starts from (`cw work --base`): suggestions while typing, the project's setting (server: git-branches.ts)

export interface ProjectBase { baseBranch: string | null; repoDefault: string | null }
export interface BranchSuggestions { repoDefault: string | null; branches: Array<{ name: string; at: number }>; fetchError?: string }

export const branchesUrl = (project: string, query: string, fetch = false) =>
  `/api/cw/branches/${encodeURIComponent(project)}?q=${encodeURIComponent(query.trim())}${fetch ? '&fetch=1' : ''}`

export const projectSettingsUrl = (project: string) => `/api/cw/project-settings/${encodeURIComponent(project)}`

export const cleanBranch = (value: string) => value.trim().replace(/^origin\//, '')

// where a task starts when its field is left empty
export function baseHint(setting: ProjectBase | null): string {
  if (setting?.baseBranch) return `${setting.baseBranch} (project)`
  if (setting?.repoDefault) return `${setting.repoDefault} (repo default)`
  return 'the repo default'
}
