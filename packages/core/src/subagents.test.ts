import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { SubagentTracker, readSubagentTranscript, toolTarget } from './subagents.js'
import type { HookEvent } from './session-state.js'

describe('toolTarget', () => {
  it('keeps a short, harmless pointer at what the tool works on', () => {
    expect(toolTarget('Read', { file_path: '/repo/packages/console/src/pages/TaskDetail.tsx' })).toBe('TaskDetail.tsx')
    expect(toolTarget('Grep', { pattern: 'hookEvent', path: '/repo' })).toBe('"hookEvent"')
    expect(toolTarget('Glob', { pattern: '**/*.test.ts' })).toBe('"**/*.test.ts"')
    expect(toolTarget('Bash', { command: 'pnpm test --filter core && echo done' })).toBe('pnpm test')
    expect(toolTarget('Bash', { command: 'API_KEY=secret curl https://x' })).toBe('curl')
    expect(toolTarget('Bash', { command: 'cd packages/core/src && ls -la' })).toBe('ls')
    expect(toolTarget('WebFetch', { url: 'https://docs.example.com/a/b?token=1' })).toBe('docs.example.com')
    expect(toolTarget('Agent', { description: 'Read a.txt', prompt: 'long', subagent_type: 'Explore' })).toBe('Read a.txt')
    expect(toolTarget('mcp__linear__get_issue', { id: 'X-1' })).toBeUndefined()
    expect(toolTarget('Grep', { pattern: 'x'.repeat(200) })!.length).toBeLessThanOrEqual(62)
  })
})

describe('SubagentTracker', () => {
  let tracker: SubagentTracker
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(1000); tracker = new SubagentTracker() })
  afterEach(() => vi.useRealTimers())

  const send = (event: Partial<HookEvent> & { name: string }) => tracker.event('p::a', { sessionId: 'lead', ...event })

  it('builds a subagent from the Agent call and its start, then follows its tools and stop', () => {
    send({ name: 'PreToolUse', toolName: 'Read', toolTarget: 'a.ts', transcriptPath: '/home/.claude/projects/x/lead.jsonl' })
    send({ name: 'PreToolUse', toolName: 'Agent', task: { description: 'Read a.txt', subagentType: 'Explore' } })
    vi.setSystemTime(2000)
    send({ name: 'SubagentStart', agentId: 'a1', agentType: 'Explore' })
    send({ name: 'PreToolUse', agentId: 'a1', agentType: 'Explore', toolName: 'Grep', toolTarget: '"x"' })
    send({ name: 'PreToolUse', agentId: 'a1', agentType: 'Explore', toolName: 'Read', toolTarget: 'a.txt' })
    let view = tracker.view('p::a')
    expect(view.main).toEqual({ tool: { name: 'Agent', target: 'Read a.txt' } })
    expect(view.agents).toEqual([{
      id: 'a1', type: 'Explore', description: 'Read a.txt', state: 'working',
      tool: { name: 'Read', target: 'a.txt' }, toolUses: 2, startedAt: 2000, endedAt: null,
    }])
    expect(tracker.transcriptPath('p::a', 'a1')).toBe('/home/.claude/projects/x/lead/subagents/agent-a1.jsonl')

    send({ name: 'PermissionRequest', agentId: 'a1', toolName: 'Bash', toolTarget: 'pnpm test' })
    expect(tracker.view('p::a').agents[0]).toMatchObject({ state: 'permission', tool: { name: 'Bash', target: 'pnpm test' } })
    send({ name: 'PostToolUse', agentId: 'a1', toolName: 'Bash' })
    expect(tracker.view('p::a').agents[0].state).toBe('working')

    vi.setSystemTime(5000)
    send({ name: 'SubagentStop', agentId: 'a1', agentType: 'Explore', agentTranscriptPath: '/home/.claude/projects/x/lead/subagents/agent-a1.jsonl' })
    view = tracker.view('p::a')
    expect(view.agents[0]).toMatchObject({ state: 'done', endedAt: 5000, tool: null })
  })

  it('pairs each start with the oldest Agent call of its type, and falls back to the stop\'s description', () => {
    send({ name: 'PreToolUse', toolName: 'Agent', task: { description: 'Plan it', subagentType: 'Plan' } })
    send({ name: 'PreToolUse', toolName: 'Agent', task: { description: 'Look around', subagentType: 'Explore' } })
    send({ name: 'SubagentStart', agentId: 'e', agentType: 'Explore' })
    send({ name: 'SubagentStart', agentId: 'p', agentType: 'Plan' })
    send({ name: 'SubagentStart', agentId: 'g', agentType: 'general-purpose' })
    send({ name: 'SubagentStop', agentId: 'g', agentType: 'general-purpose', description: 'From the stop' })
    const byId = Object.fromEntries(tracker.view('p::a').agents.map(a => [a.id, a.description]))
    expect(byId).toEqual({ e: 'Look around', p: 'Plan it', g: 'From the stop' })
  })

  it('keeps the main agent\'s tool through a subagent\'s handback, hides Claude Code\'s plumbing and helpers', () => {
    send({ name: 'PreToolUse', toolName: 'Agent', task: { description: 'Read a.txt', subagentType: 'Explore' } })
    send({ name: 'SubagentStart', agentId: 'a1', agentType: 'Explore' })
    send({ name: 'PreToolUse', agentId: 'a1', agentType: 'Explore', toolName: 'Read', toolTarget: 'a.txt' })
    send({ name: 'PreToolUse', agentId: 'a1', agentType: 'Explore', toolName: 'SubagentHandback' })
    send({ name: 'SubagentStop', agentId: 'a1', agentType: 'Explore' })
    send({ name: 'UserPromptSubmit' })
    send({ name: 'SubagentStop', agentId: 'helper' })
    const view = tracker.view('p::a')
    expect(view.main?.tool.name).toBe('Agent')
    expect(view.agents.map(a => [a.id, a.toolUses])).toEqual([['a1', 1]])
    send({ name: 'Stop' })
    expect(tracker.view('p::a').main).toBeNull()
  })

  it('meets a subagent it missed the start of, and forgets everything on a new session', () => {
    send({ name: 'PreToolUse', agentId: 'late', agentType: 'Explore', toolName: 'Read' })
    expect(tracker.view('p::a').agents).toHaveLength(1)
    tracker.event('p::a', { name: 'SessionStart', sessionId: 'next', source: 'clear' })
    expect(tracker.view('p::a')).toEqual({ main: null, agents: [] })
  })

  it('keeps a bounded list, oldest finished ones dropped first', () => {
    for (let i = 0; i < 30; i++) {
      send({ name: 'SubagentStart', agentId: `a${i}`, agentType: 'Explore' })
      if (i < 28) send({ name: 'SubagentStop', agentId: `a${i}` })
    }
    const agents = tracker.view('p::a').agents
    expect(agents.length).toBe(20)
    expect(agents.filter(a => a.state === 'working').map(a => a.id)).toEqual(['a28', 'a29'])
    expect(agents.some(a => a.id === 'a0')).toBe(false)
  })

  it('refuses an agent id that could leave the subagents folder', () => {
    send({ name: 'SubagentStart', agentId: '../../etc', agentType: 'Explore', transcriptPath: '/t/lead.jsonl' })
    expect(tracker.view('p::a').agents).toEqual([])
    expect(tracker.transcriptPath('p::a', '../../etc')).toBeNull()
  })

  it('keeps the main session\'s transcript, never a subagent\'s', () => {
    expect(tracker.sessionTranscript('p::a')).toBeNull()
    send({ name: 'SessionStart', source: 'startup', transcriptPath: '/home/.claude/projects/x/lead.jsonl' })
    send({ name: 'PreToolUse', agentId: 'a1', toolName: 'Read', transcriptPath: '/home/.claude/projects/x/lead/subagents/agent-a1.jsonl' })
    expect(tracker.sessionTranscript('p::a')).toBe('/home/.claude/projects/x/lead.jsonl')
    tracker.event('p::b', { name: 'SessionStart', sessionId: 'b', transcriptPath: '/home/.claude/projects/x/notes.txt' })
    expect(tracker.sessionTranscript('p::b')).toBeNull()
  })
})

describe('readSubagentTranscript', () => {
  const dir = join(import.meta.dirname, '../.test-subagent-transcript')
  beforeEach(() => mkdirSync(dir, { recursive: true }))
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('reads the prompt, the tool calls and the last answer', async () => {
    const file = join(dir, 'agent-a1.jsonl')
    const lines = [
      { type: 'user', timestamp: '2026-12-03T10:00:00.000Z', message: { role: 'user', content: 'Find where hook events go' } },
      { type: 'assistant', timestamp: '2026-12-03T10:00:02.000Z', message: { role: 'assistant', content: [{ type: 'text', text: 'Looking.' }, { type: 'tool_use', name: 'Grep', input: { pattern: 'hookEvent' } }] } },
      { type: 'user', timestamp: '2026-12-03T10:00:03.000Z', message: { role: 'user', content: [{ type: 'tool_result', content: 'server.ts:213' }] } },
      { type: 'assistant', timestamp: '2026-12-03T10:00:05.000Z', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Read', input: { file_path: '/r/server.ts' } }] } },
      { type: 'assistant', timestamp: '2026-12-03T10:00:09.000Z', message: { role: 'assistant', content: [{ type: 'text', text: 'It is called from server.ts:213.' }] } },
    ]
    writeFileSync(file, lines.map(l => JSON.stringify(l)).join('\n') + '\n{broken')
    expect(await readSubagentTranscript(file)).toEqual({
      prompt: 'Find where hook events go',
      steps: [
        { tool: 'Grep', target: '"hookEvent"', at: Date.parse('2026-12-03T10:00:02.000Z') },
        { tool: 'Read', target: 'server.ts', at: Date.parse('2026-12-03T10:00:05.000Z') },
      ],
      answer: 'It is called from server.ts:213.',
    })
  })

  it('takes the answer a subagent hands back through SubagentHandback', async () => {
    const file = join(dir, 'agent-a2.jsonl')
    const lines = [
      { type: 'user', message: { content: [{ type: 'text', text: 'Map the pages' }] } },
      { type: 'assistant', message: { content: [{ type: 'text', text: 'Mapping.' }, { type: 'tool_use', name: 'Glob', input: { pattern: '*.tsx' } }] } },
      { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'SubagentHandback', input: { message: 'Eleven pages, one per view.' } }] } },
    ]
    writeFileSync(file, lines.map(l => JSON.stringify(l)).join('\n'))
    expect(await readSubagentTranscript(file)).toEqual({
      prompt: 'Map the pages', steps: [{ tool: 'Glob', target: '"*.tsx"', at: null }], answer: 'Eleven pages, one per view.',
    })
  })

  it('answers null for a file that is not there yet', async () => {
    expect(await readSubagentTranscript(join(dir, 'nope.jsonl'))).toBeNull()
  })
})
