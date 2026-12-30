import { describe, it, expect } from 'vitest'
import type { CWSession, SessionStateEntry } from '@forge-dev/core'
import { ageText, allTasks, awakeLine, blockText, composerMode, permissionView, pushState, toolBlock, phoneSections, phoneStartFrom, phoneTitle, shortWait, viewState, visibleArea } from './config.js'
import { parseVoiceCommand } from '../config/voiceCommand.js'
import { lastAgentLine, mergeConversation, turnsOf, type ConversationItem } from '../config/conversation.js'

const NOW = new Date(2026, 11, 11, 15, 0, 0).getTime()
const MIN = 60_000

const session = (task: string, opened = NOW - 5 * MIN, extra: Partial<CWSession> = {}): CWSession => ({
  project: 'app', task, type: 'task', account: 'acme', worktree: '/w', notes: '', status: 'active',
  created: new Date(opened).toISOString(), last_opened: new Date(opened).toISOString(), opens: 1, sessionDir: `task-${task}`, ...extra,
})
const entry = (state: SessionStateEntry['state'], since: number, extra: Partial<SessionStateEntry> = {}): SessionStateEntry =>
  ({ state, since, confidence: 1, source: 'hook', ...extra })

describe('allTasks', () => {
  const DAY = 24 * 60 * MIN
  it('lists every open task but those already above (needing you or working), last opened first', () => {
    const spaces = [
      session('OLD-1', NOW - 30 * DAY),
      session('NEW-1', NOW - MIN),
      session('WAIT-1', NOW - 2 * MIN),
      session('RUN-1', NOW - 3 * MIN),
      session('DONE-1', NOW - 4 * MIN, { status: 'done' }),
      session('MID-1', NOW - 3 * DAY),
    ]
    const states = { 'app::task-WAIT-1': entry('waiting', NOW - MIN), 'app::task-RUN-1': entry('working', NOW - MIN) }
    expect(allTasks(spaces, states, NOW, '').map(c => c.session.task)).toEqual(['NEW-1', 'MID-1', 'OLD-1'])
    expect(allTasks(spaces, states, NOW, '')[2]).toMatchObject({ action: 'resume', live: false })
  })

  it('finds a task by its words, project or ticket, ignoring case and accents', () => {
    const spaces = [
      session('Revisa que los clips avancen', NOW - MIN, { project: 'viral-shorts', sessionDir: 'task-clips' }),
      session('MOB-129 Login', NOW - 2 * MIN, { project: 'triton', sessionDir: 'task-MOB-129' }),
      session('Pagos', NOW - 3 * MIN, { project: 'tienda', sessionDir: 'task-pagos' }),
    ]
    expect(allTasks(spaces, {}, NOW, 'CLÍPS').map(c => c.session.project)).toEqual(['viral-shorts'])
    expect(allTasks(spaces, {}, NOW, 'triton').map(c => c.session.task)).toEqual(['MOB-129 Login'])
    expect(allTasks(spaces, {}, NOW, 'mob-129').map(c => c.session.project)).toEqual(['triton'])
    expect(allTasks(spaces, {}, NOW, '  pagos tienda ').map(c => c.session.project)).toEqual(['tienda'])
    expect(allTasks(spaces, {}, NOW, 'nada que ver')).toEqual([])
  })
})

describe('ageText', () => {
  it('says how long ago in minutes, hours, then days', () => {
    expect(ageText(30_000)).toBe('30 s')
    expect(ageText(5 * MIN)).toBe('5 m')
    expect(ageText(3 * 60 * MIN)).toBe('3 h')
    expect(ageText(26 * 60 * MIN)).toBe('1 d')
    expect(ageText(40 * 24 * 60 * MIN)).toBe('40 d')
  })
})

describe('phoneSections', () => {
  it('puts the sessions that need you first, longest wait first, then the working ones, then today\'s idle ones', () => {
    const spaces = [session('A-1'), session('A-2'), session('A-3'), session('A-4'), session('A-5')]
    const states = {
      'app::task-A-1': entry('working', NOW - 2 * MIN),
      'app::task-A-2': entry('waiting', NOW - 1 * MIN),
      'app::task-A-3': entry('permission', NOW - 3 * MIN, { permission: { tool: 'Bash', target: 'pnpm test' } }),
      'app::task-A-4': entry('idle', NOW - 30 * MIN),
    }
    const { needs, working, idleToday } = phoneSections(spaces, states, NOW)
    expect(needs.map(c => c.session.task)).toEqual(['A-3', 'A-2'])
    expect(working.map(c => c.session.task)).toEqual(['A-1'])
    expect(idleToday.map(c => c.session.task).sort()).toEqual(['A-4', 'A-5'])
    expect(needs[0]).toMatchObject({ key: 'app::task-A-3', label: 'A-3', state: 'permission', waitMs: 3 * MIN, action: 'permission', live: true })
    expect(needs[1]).toMatchObject({ state: 'waiting', action: 'reply', ask: null, live: true })
    expect(working[0]).toMatchObject({ state: 'working', action: 'open', waitMs: 2 * MIN })
  })

  it('reads a permission as the tool and what it acts on', () => {
    const spaces = [session('B-1'), session('B-2')]
    const states = {
      'app::task-B-1': entry('permission', NOW, { permission: { tool: 'Bash', target: 'pnpm test' } }),
      'app::task-B-2': entry('permission', NOW, { permission: { tool: 'WebFetch' } }),
    }
    const asks = phoneSections(spaces, states, NOW).needs.map(c => c.ask)
    expect(asks).toEqual(['Bash: pnpm test', 'WebFetch'])
  })

  it('offers Resume for a session with no live terminal', () => {
    const spaces = [session('C-1'), session('C-2')]
    const states = { 'app::task-C-2': entry('exited', NOW - MIN, { exitCode: 0 }) }
    const { idleToday } = phoneSections(spaces, states, NOW)
    expect(idleToday.map(c => [c.session.task, c.action, c.live, c.state])).toEqual([
      ['C-1', 'resume', false, null],
      ['C-2', 'resume', false, 'exited'],
    ])
    expect(idleToday[0].waitMs).toBeNull()
  })

  it('leaves yesterday\'s and closed sessions out of idle today, newest first, ten at most', () => {
    const yesterday = new Date(2026, 11, 10, 23, 30).getTime()
    const spaces = [
      session('Y-1', yesterday),
      session('D-1', NOW - MIN, { status: 'done' }),
      ...Array.from({ length: 12 }, (_, i) => session(`T-${i}`, NOW - (i + 1) * MIN)),
    ]
    const { idleToday } = phoneSections(spaces.reverse(), {}, NOW)
    expect(idleToday).toHaveLength(10)
    expect(idleToday.map(c => c.session.task)).toEqual(Array.from({ length: 10 }, (_, i) => `T-${i}`))
  })

  it('keeps a working session that was opened yesterday', () => {
    const spaces = [session('W-1', new Date(2026, 11, 9).getTime())]
    expect(phoneSections(spaces, { 'app::task-W-1': entry('working', NOW) }, NOW).working).toHaveLength(1)
  })
})

describe('shortWait', () => {
  it('reads seconds, minutes and hours the way a glance needs', () => {
    expect(shortWait(12_000)).toBe('12 s')
    expect(shortWait(3 * MIN + 20_000)).toBe('3 m')
    expect(shortWait(60 * MIN)).toBe('1 h')
    expect(shortWait(80 * MIN)).toBe('1 h 20 m')
  })
})

describe('awakeLine', () => {
  const spaces = [session('K-1')]
  const keepAwake = (k: Partial<{ enabled: boolean; mode: 'sessions' | 'always'; batteryWhileWorking: boolean; onPower: boolean | null; holding: boolean; until: number | null; reason: string | null }>) =>
    ({ device: null, keepAwake: { enabled: true, onPower: true, holding: false, until: null, reason: null, ...k } })

  it('says nothing until the Mac answers, or when keep-awake is off', () => {
    expect(awakeLine(null, spaces, 0, NOW)).toBeNull()
    expect(awakeLine(keepAwake({ enabled: false }), spaces, 0, NOW)).toBeNull()
  })

  it('says the Mac sleeps on battery', () => {
    expect(awakeLine(keepAwake({ onPower: false }), spaces, 2, NOW)).toBe('on battery · will sleep')
  })

  it('says why it stays awake', () => {
    expect(awakeLine(keepAwake({ holding: true, until: NOW + 20 * MIN, reason: 'app::task-K-1' }), spaces, 3, NOW)).toBe('on power · awake while 3 run')
    expect(awakeLine(keepAwake({ holding: true, until: NOW + 80 * MIN, reason: 'app::task-K-1' }), spaces, 0, NOW)).toBe('awake 1 h 20 m more for K-1')
    expect(awakeLine(keepAwake({ holding: true, until: NOW + 5 * MIN, reason: 'app::gone' }), spaces, 0, NOW)).toBe('awake 5 m more for gone')
    expect(awakeLine(keepAwake({}), spaces, 0, NOW)).toBe('on power · will sleep when idle')
  })

  it('counts the running sessions the Mac reports over the ones the phone sees', () => {
    const me = keepAwake({ holding: true, until: NOW + 20 * MIN, reason: 'app::task-K-1' })
    expect(awakeLine({ ...me, keepAwake: { ...me.keepAwake, running: 2 } }, spaces, 0, NOW)).toBe('on power · awake while 2 run')
  })

  it('on battery, stays awake while sessions run when asked to', () => {
    expect(awakeLine(keepAwake({ onPower: false, batteryWhileWorking: true, running: 1 } as never), spaces, 0, NOW)).toBe('on battery · awake while 1 run')
    expect(awakeLine(keepAwake({ onPower: false, batteryWhileWorking: true }), spaces, 0, NOW)).toBe('on battery · will sleep')
  })

  it('says always awake, and names a session held with no limit', () => {
    expect(awakeLine(keepAwake({ mode: 'always', holding: true }), spaces, 0, NOW)).toBe('on power · always awake')
    expect(awakeLine(keepAwake({ holding: true, until: null, reason: 'app::task-K-1' }), spaces, 0, NOW)).toBe('awake while K-1 waits on you')
  })
})

describe('phoneStartFrom', () => {
  const projects = { orky: { path: '/p/orky', account: 'acme' }, kioku: { path: '/p/kioku', account: 'other' } }
  const known = { projects: Object.keys(projects), accounts: ['acme', 'other'] }
  const heard = (text: string) => parseVoiceCommand(text, known)

  it('sends a command without a project to the Mac', () => {
    const out = phoneStartFrom(heard('task ABC-12'), projects, known.accounts)
    expect(out).toEqual({ finishOnMac: expect.stringContaining('project') })
  })

  it('sends a loop and a clipboard start to the Mac', () => {
    expect(phoneStartFrom(heard('loop en orky'), projects, known.accounts)).toHaveProperty('finishOnMac')
    expect(phoneStartFrom({ ...heard('task en orky'), clipboard: true }, projects, known.accounts)).toHaveProperty('finishOnMac')
  })

  it('starts a task with the project\'s account, or the one said', () => {
    const cmd = heard('task en orky ABC-12')
    expect(phoneStartFrom(cmd, projects, known.accounts)).toMatchObject({ type: 'dev', project: 'orky', account: 'acme', value: cmd.task, projects })
    expect(phoneStartFrom({ ...cmd, account: 'other' }, projects, known.accounts)).toMatchObject({ account: 'other' })
  })

  it('starts a general session without a project on the first account', () => {
    expect(phoneStartFrom({ ...heard('sesión general'), type: 'general' }, projects, known.accounts)).toMatchObject({ type: 'general', project: '', account: 'acme' })
    expect(phoneStartFrom({ ...heard('sesión general'), type: 'general' }, projects, [])).toHaveProperty('finishOnMac')
  })
})

describe('mergeConversation', () => {
  const item = (id: string, text = id): ConversationItem => ({ id, role: 'agent', text, at: null })
  it('adds newer items once and keeps their order', () => {
    expect(mergeConversation([item('a'), item('b')], [item('b'), item('c')]).map(i => i.id)).toEqual(['a', 'b', 'c'])
    expect(mergeConversation([], [item('x')]).map(i => i.id)).toEqual(['x'])
    expect(mergeConversation([item('a')], []).map(i => i.id)).toEqual(['a'])
  })
})

describe('lastAgentLine', () => {
  it('is the last agent message, clipped to 200 characters', () => {
    const items: ConversationItem[] = [
      { id: '1', role: 'agent', text: 'old', at: null },
      { id: '2', role: 'agent', text: 'x'.repeat(250), at: null },
      { id: '3', role: 'tool', tool: 'Read', target: 'a.ts', at: null },
    ]
    expect(lastAgentLine(items)).toBe(`${'x'.repeat(199)}…`)
    expect(lastAgentLine([{ id: '1', role: 'user', text: 'hi', at: null }])).toBeNull()
  })
})

describe('composerMode', () => {
  const card = (action: 'permission' | 'reply' | 'open' | 'resume') => phoneSections(
    [session('C-1')],
    action === 'resume' ? {} : { 'app::task-C-1': entry(action === 'permission' ? 'permission' : action === 'reply' ? 'waiting' : 'working', NOW) },
    NOW,
  )
  it('replies to a live Claude Code session, resumes one without a terminal, reads others', () => {
    const live = card('reply')
    expect(composerMode(live.needs[0]!, 'claude')).toBe('reply')
    expect(composerMode(live.needs[0]!, undefined)).toBe('reply')
    expect(composerMode(card('open').working[0]!, 'claude')).toBe('reply')
    expect(composerMode(card('resume').idleToday[0]!, 'claude')).toBe('resume')
    expect(composerMode(live.needs[0]!, 'codex')).toBe('readonly')
  })
})

describe('toolBlock', () => {
  const tools = {
    account: 'acme',
    mcps: [{ name: 'kioku', type: 'stdio', source: 'account' }],
    plugins: [],
    claudeAi: { state: 'ok' as const, detail: null, connectors: [
      { name: 'Linear', status: 'connected' as const, tools: 30 },
      { name: 'Notion', status: 'needs_auth' as const, tools: 0 },
    ] },
  }
  it('names the tools turned off for the session and the connectors that need sign-in', () => {
    expect(toolBlock(tools, { disabledMcps: ['mcp__claude_ai_Linear'], launched: ['mcp__claude_ai_Linear'] }))
      .toEqual({ off: ['Linear'], needsSignIn: ['Notion'] })
  })
  it('is null when every tool is on and signed in', () => {
    const ok = { ...tools, claudeAi: { ...tools.claudeAi, connectors: [tools.claudeAi.connectors[0]!] } }
    expect(toolBlock(ok, { disabledMcps: [], launched: [] })).toBeNull()
    expect(toolBlock(null, null)).toBeNull()
  })
})

describe('blockText', () => {
  it('says what is off and what needs sign-in', () => {
    expect(blockText({ off: ['Linear'], needsSignIn: ['Notion'] })).toBe('Linear is off for this session · Notion needs sign-in')
    expect(blockText({ off: ['Linear', 'Slack'], needsSignIn: [] })).toBe('Linear, Slack are off for this session')
  })
})

describe('pushState', () => {
  const base = { supported: true, standalone: false, ios: false, permission: 'default' as NotificationPermission, subscribed: false }
  it('asks on Android Chrome without installing', () => {
    expect(pushState(base)).toBe('ask')
  })
  it('needs Add to Home Screen first on an iPhone in Safari', () => {
    expect(pushState({ ...base, ios: true })).toBe('needs-install')
    expect(pushState({ ...base, ios: true, standalone: true })).toBe('ask')
  })
  it('is on once granted and subscribed, blocked when refused, unsupported without push', () => {
    expect(pushState({ ...base, permission: 'granted', subscribed: true })).toBe('on')
    expect(pushState({ ...base, permission: 'granted' })).toBe('ask')
    expect(pushState({ ...base, permission: 'denied' })).toBe('blocked')
    expect(pushState({ ...base, supported: false })).toBe('unsupported')
  })
})

describe('permissionView', () => {
  it('offers the answers the prompt has, and sends an unreadable prompt to the Mac or Open in Claude', () => {
    expect(permissionView(undefined)).toEqual({ kind: 'loading' })
    expect(permissionView({ prompt: { question: 'Do you want to proceed?', options: [] }, answers: ['allow', 'deny'] })).toEqual({ kind: 'answer', answers: ['allow', 'deny'] })
    expect(permissionView({ prompt: null, answers: [] })).toEqual({ kind: 'elsewhere' })
  })

  it('offers a menu as its options, leaving out the typed one, and sends checkboxes to the Mac', () => {
    const menu = {
      question: 'Which colour do you prefer?', selected: 0, multi: false,
      options: [{ index: 0, label: 'Red', detail: 'Choose red' }, { index: 1, label: 'Blue' }, { index: 2, label: 'Type something else', typed: true }],
    }
    expect(permissionView({ prompt: null, answers: [], menu })).toEqual({
      kind: 'menu', question: 'Which colour do you prefer?', options: [{ index: 0, label: 'Red', detail: 'Choose red' }, { index: 1, label: 'Blue' }], typed: true,
    })
    expect(permissionView({ prompt: null, answers: [], menu: { ...menu, multi: true } })).toEqual({ kind: 'elsewhere' })
  })
})

describe('phoneTitle', () => {
  it('reads as a title and keeps a ticket as its id', () => {
    expect(phoneTitle(session('fix-login'))).toBe('Fix login')
    expect(phoneTitle(session('acn-214'))).toBe('ACN-214')
    expect(phoneTitle(session('', NOW, { type: 'review', pr: '12' }))).toBe('Review of #12')
    expect(phoneTitle(session('', NOW, { type: 'general', task: undefined, firstPrompt: 'why is a/b slow?' }))).toBe('why is a/b slow?')
  })
})

describe('viewState', () => {
  it('tells a question from a permission and from work that is ready', () => {
    expect(viewState(undefined)).toBe('idle')
    expect(viewState(entry('working', NOW))).toBe('working')
    expect(viewState(entry('waiting', NOW))).toBe('unread')
    expect(viewState(entry('waiting', NOW), true)).toBe('question')
    expect(viewState(entry('permission', NOW, { permission: { tool: 'Bash', target: 'ls' } }))).toBe('permission')
    expect(viewState(entry('permission', NOW, { permission: { tool: 'AskUserQuestion' } }))).toBe('question')
    expect(viewState(entry('exited', NOW, { exitCode: 1 }))).toBe('error')
    expect(viewState(entry('exited', NOW, { exitCode: 0 }))).toBe('idle')
  })
})

describe('turnsOf', () => {
  it('folds steps in a row and leaves the items as they were', () => {
    const item = (id: string, role: ConversationItem['role']): ConversationItem => ({ id, role, at: null })
    const items = [item('1', 'user'), item('2', 'tool'), item('3', 'tool'), item('4', 'agent'), item('5', 'tool')]
    expect(turnsOf(items).map(t => (t.kind === 'steps' ? t.items.map(i => i.id) : t.id))).toEqual(['1', ['2', '3'], '4', ['5']])
    expect(turnsOf(items)).toEqual(turnsOf(items))
  })
})

describe('visibleArea', () => {
  it('is what the keyboard leaves, and nothing while it is closed or the page is zoomed', () => {
    expect(visibleArea(844, { height: 844, offsetTop: 0, scale: 1 })).toBeNull()
    expect(visibleArea(844, { height: 790, offsetTop: 0, scale: 1 })).toBeNull()
    expect(visibleArea(844, { height: 508.4, offsetTop: 12.2, scale: 1 })).toEqual({ height: 508, top: 12 })
    expect(visibleArea(844, { height: 422, offsetTop: 0, scale: 2 })).toBeNull()
  })
})
