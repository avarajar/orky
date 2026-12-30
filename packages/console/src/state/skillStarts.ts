import type { PluginEntry, SkillEntry } from '@forge-dev/core'
import { showToast } from '@forge-dev/ui'
import { errorText } from '../config/api.js'
import { buildProposeDescription, proposeTaskName } from '../config/plugins.js'
import { startSession, type StartBody } from './actions.js'
import { accounts, projectMap } from './live.js'
import { go, toSession } from './nav.js'

// Sessions the Skills page starts

async function start(body: StartBody, started: string): Promise<boolean> {
  try {
    go(toSession(await startSession(body)))
    showToast(started, 'success')
    return true
  } catch (err) {
    showToast(errorText(err), 'error')
    return false
  }
}

// a skill's session runs on its account, or in its project on the project's account
function placeOf(scope: string, scopeRef: string): { account: string; project?: string } {
  const project = scope === 'project' ? projectMap.value[scopeRef] : undefined
  if (project) return { account: project.account, project: scopeRef }
  return { account: scope === 'account' ? scopeRef : accounts.value[0] || 'default' }
}

export function createSkill(scope: string, scopeRef: string, wanted: string): void {
  const place = placeOf(scope, scopeRef)
  const folder = scope === 'global' ? '~/.claude/skills/'
    : scope === 'account' ? `~/.cw/accounts/${scopeRef}/skills/`
    : `${place.project ? projectMap.value[place.project].path : '<project>'}/.claude/skills/`
  const description = [
    'Use the skill-creator skill to create a new Claude Code skill.',
    '',
    `The user wants: ${wanted}`,
    `Target scope: ${scope}${scope !== 'global' ? ` (${scopeRef})` : ''}`,
    `Save location: ${folder}`,
    '',
    'Before creating from scratch, search for existing similar skills:',
    '1. Search skills.sh for related skills (WebSearch or WebFetch https://skills.sh/api/search?q=<keywords>)',
    '2. Search GitHub for claude-code skill repos',
    '3. Present what you find — let the user pick a base or start fresh',
    '',
    'Then use skill-creator to build/customize the skill and save it.',
  ].join('\n')
  void start({ type: 'general', ...place, description }, 'AI skill creation session started')
}

export function runSkill(skill: SkillEntry): void {
  void start({ type: 'general', ...placeOf(skill.scope, skill.scopeRef), description: `Use the ${skill.name} skill.` }, `Session started with ${skill.name}`)
}

// plugins load in Claude Code only, so the session that writes the skill runs there too
export async function proposeSkill(plugin: PluginEntry, text: string, area: string | undefined, account: string): Promise<boolean> {
  if (!plugin.project) return false
  return start({
    type: 'task', project: plugin.project, task: proposeTaskName(text), description: buildProposeDescription(plugin, text, area), account, harness: 'claude',
  }, `Proposing a skill in ${plugin.project}`)
}
