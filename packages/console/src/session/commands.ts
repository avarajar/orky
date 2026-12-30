import { loadPlugins, plugins } from '../hooks/usePlugins.js'
import { loadSkills, skills } from '../hooks/useSkills.js'
import type { SessionView } from '../state/live.js'
import type { Command } from './conversation.js'

const BUILT_IN: Command[] = [
  { name: '/compact', about: 'Shorten the conversation and go on' },
  { name: '/clear', about: 'Start over with an empty context' },
  { name: '/init', about: 'Write a CLAUDE.md for this project' },
]

export function loadCommands(): void {
  if (!plugins.value) loadPlugins().catch(() => {})
  if (!skills.value) loadSkills().catch(() => {})
}

// Claude Code's own, the account's plugins and the skills it can reach
export function commandsOf(s: SessionView): Command[] {
  const fromPlugins = (plugins.value ?? [])
    .filter(p => p.installs.some(i => i.enabled && (i.scope === 'global' || i.scopeRef === s.account)))
    .flatMap(p => [...p.commands.map(c => ({ name: c.name, about: c.description })), ...p.skills.flatMap(k => (k.command ? [{ name: k.command, about: k.description }] : []))])
  const own = (skills.value ?? [])
    .filter(k => k.scope === 'global' || (k.scope === 'account' && k.scopeRef === s.account) || (k.scope === 'project' && k.scopeRef === s.project))
    .map(k => ({ name: `/${k.dirName}`, about: k.description }))
  return [...BUILT_IN, ...fromPlugins, ...own]
}
