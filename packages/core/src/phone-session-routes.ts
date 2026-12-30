import { Hono } from 'hono'
import type { SessionStateEntry } from './session-state.js'
import { readConversation } from './conversation.js'
import { optionFor, parsePermissionPrompt, type PermissionAnswer } from './permission-prompt.js'
import { keysToReach, parseChoiceMenu } from './choice-menu.js'
import { interruptedMarks, isBusyScreen, promptText } from './interrupt.js'
import { findRemoteControlUrl, remoteControlConfirmation, remoteControlEchoes, remoteControlProblem } from './remote-control.js'

// What the phone does with one session, mounted under /api/cw: read its conversation, reply to it, answer
// its permission prompt and hand it to Claude Code's Remote Control. The phone gateway allowlists these routes; the Mac's console may use them too.

export interface PhoneSessionInfo {
  harness?: string
  account?: string
}

export interface PhoneSessionDeps {
  // the CW or general session, null when Forge does not know it
  session: (project: string, sessionDir: string) => PhoneSessionInfo | null
  state: (key: string) => SessionStateEntry | undefined
  readScreen: (key: string) => Promise<string | null>
  hasTerminal: (key: string) => boolean
  // raw keys into the session's terminal, no Enter
  write: (key: string, data: string) => boolean
  // a line and then Enter, as PTYManager.typeLine
  typeLine: (project: string, sessionDir: string, text: string) => boolean
  // the turn ended with no hook to say so
  turnStopped: (key: string) => void
  // the session's Claude Code transcript, when one is known
  transcript: (key: string) => string | null
}

export interface PhoneSessionOptions {
  // how often and how long the Remote Control link is waited for
  remoteControl?: { pollMs?: number; timeoutMs?: number }
  // how often and how long a menu's selection is watched before Enter
  choice?: { pollMs?: number; timeoutMs?: number }
  // how often and how long the screen is read after Esc
  interrupt?: { pollMs?: number; timeoutMs?: number }
}

const REPLY_MAX = 4000
// on the Mac a log or a file is pasted too
const REPLY_MAX_LOCAL = 20_000
const ANSWERS = new Set<PermissionAnswer>(['allow', 'deny', 'allow-session'])

// newlines stay (Claude Code's prompt takes them as new lines); every other control key, Esc included, is dropped
export const replyText = (text: string) => text.replace(/\r\n?/g, '\n').replace(/\t/g, '  ').replace(/[\x00-\x09\x0b-\x1f\x7f]/g, '')

const keyOf = (project: string, sessionDir: string) => `${project}::${sessionDir}`

// sessions written before CW knew harnesses run Claude Code
const isClaude = (s: PhoneSessionInfo | null) => (s?.harness ?? 'claude') === 'claude'

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

export function phoneSessionRoutes(deps: PhoneSessionDeps, options: PhoneSessionOptions = {}): Hono {
  const app = new Hono()
  const pollMs = options.remoteControl?.pollMs ?? 500
  const timeoutMs = options.remoteControl?.timeoutMs ?? 15_000
  const choicePollMs = options.choice?.pollMs ?? 100
  const choiceTimeoutMs = options.choice?.timeoutMs ?? 2000
  const interruptPollMs = options.interrupt?.pollMs ?? 200
  const interruptTimeoutMs = options.interrupt?.timeoutMs ?? 5000

  // the session's conversation from its transcript; ?after=<cursor> answers only newer items
  app.get('/conversation/:project/:sessionDir', async (c) => {
    const { project, sessionDir } = c.req.param()
    if (!isClaude(deps.session(project, sessionDir))) return c.json({ error: 'The conversation is shown for Claude Code sessions' }, 400)
    const limitRaw = c.req.query('limit')
    const limit = limitRaw === undefined ? undefined : Number(limitRaw)
    if (limit !== undefined && !(Number.isInteger(limit) && limit >= 1 && limit <= 200)) return c.json({ error: 'limit must be a whole number from 1 to 200' }, 400)
    const path = deps.transcript(keyOf(project, sessionDir))
    const conversation = path ? await readConversation(path, { after: c.req.query('after') || undefined, limit }) : null
    if (!conversation) return c.json({ error: 'No conversation known for this session yet' }, 404)
    return c.json(conversation)
  })

  // the user's answer, typed into the session's prompt with Enter
  app.post('/reply/:project/:sessionDir', async (c) => {
    const { project, sessionDir } = c.req.param()
    const body = await c.req.json<{ text?: unknown }>().catch(() => ({} as { text?: unknown }))
    const text = typeof body.text === 'string' ? replyText(body.text).trim() : ''
    // the gateway names the device on everything a phone sends
    const phone = c.req.header('x-forge-device') !== undefined
    const max = phone ? REPLY_MAX : REPLY_MAX_LOCAL
    if (!text || text.length > max) return c.json({ error: `A reply of 1 to ${max} characters is required` }, 400)
    // Claude Code runs a prompt starting with ! as a shell line and one starting with / as a command, past its
    // permission prompts; the phone's full control is Remote Control, behind the claude.ai sign-in
    if (phone && (text.startsWith('!') || text.startsWith('/'))) return c.json({ error: 'Shell lines (!) and slash commands (/) are not sent from the phone; use Open in Claude' }, 400)
    if (!isClaude(deps.session(project, sessionDir))) return c.json({ error: 'Replies go to Claude Code sessions only' }, 400)
    if (deps.state(keyOf(project, sessionDir))?.state === 'permission') return c.json({ error: 'The session is asking for a permission' }, 409)
    if (!deps.typeLine(project, sessionDir, text)) return c.json({ error: 'The session has no live terminal' }, 409)
    return c.json({ ok: true })
  })

  // Esc ends the turn and leaves the session open; a message queued behind it runs next, as in Claude Code
  app.post('/interrupt/:project/:sessionDir', async (c) => {
    const { project, sessionDir } = c.req.param()
    const key = keyOf(project, sessionDir)
    const gone = () => c.json({ error: 'The session has no live terminal' }, 409)
    if (!isClaude(deps.session(project, sessionDir))) return c.json({ error: 'Only Claude Code sessions are stopped from here' }, 400)
    if (!deps.hasTerminal(key)) return gone()
    // Esc would answer the prompt
    if (deps.state(key)?.state === 'permission') return c.json({ error: 'The session is asking something. Answer it first' }, 409)
    const before = (await deps.readScreen(key)) ?? ''
    // the turn ended before the press arrived; at rest Esc could open the rewind menu
    if (deps.state(key)?.state !== 'working' && !isBusyScreen(before)) return c.json({ ok: true, restored: null })
    if (!deps.write(key, '\x1b')) return gone()
    const deadline = Date.now() + interruptTimeoutMs
    let screen = before
    for (let quiet = 0; quiet < 2;) {
      if (Date.now() >= deadline) return c.json({ error: 'It did not stop. Look at its screen' }, 409)
      await sleep(interruptPollMs)
      screen = (await deps.readScreen(key)) ?? ''
      if (interruptedMarks(screen) > interruptedMarks(before)) return c.json({ ok: true, restored: null })
      quiet = isBusyScreen(screen) ? 0 : quiet + 1
    }
    // stopped before it answered, Claude Code puts the message back in its prompt, where the next reply would join it
    const back = promptText(screen)
    if (!back || back === promptText(before) || deps.state(key)?.state !== 'working') return c.json({ ok: true, restored: null })
    if (!deps.write(key, '\x03')) return gone()
    deps.turnStopped(key)
    const path = deps.transcript(key)
    const said = (path ? await readConversation(path, { limit: 200 }) : null)?.items.filter(i => i.role === 'user').pop()?.text
    // the screen wraps long lines, so the transcript's copy is used when it is the same message
    const flat = (text: string) => text.replace(/\s+/g, '')
    return c.json({ ok: true, restored: said && flat(said) === flat(back) ? said : back })
  })

  // the prompt on screen and which answers the phone can give it; none for a prompt it cannot read (a plan, a
  // question with choices), which the phone sends to Open in Claude or the Mac
  app.get('/permission/:project/:sessionDir', async (c) => {
    const { project, sessionDir } = c.req.param()
    const prompt = parsePermissionPrompt((await deps.readScreen(keyOf(project, sessionDir))) ?? '')
    const answers = prompt ? (['allow', 'allow-session', 'deny'] as PermissionAnswer[]).filter(a => optionFor(a, prompt.options)) : []
    // any other menu (folder trust, a question Claude asks) comes as its options, answered through /choice
    const menu = prompt ? null : parseChoiceMenu((await deps.readScreen(keyOf(project, sessionDir))) ?? '')
    return c.json(menu ? { prompt, answers, menu } : { prompt, answers })
  })

  // one option of the menu on screen: the arrows move the selection, the screen is read until it lands on the
  // option asked for (same label), and only then Enter picks it; a menu that changed meanwhile picks nothing
  app.post('/choice/:project/:sessionDir', async (c) => {
    const { project, sessionDir } = c.req.param()
    const key = keyOf(project, sessionDir)
    const body = await c.req.json<{ index?: unknown; label?: unknown }>().catch(() => ({} as { index?: unknown; label?: unknown }))
    if (!Number.isInteger(body.index) || typeof body.label !== 'string') return c.json({ error: 'Body must be { "index": number, "label": string }' }, 400)
    const index = body.index as number
    if (!isClaude(deps.session(project, sessionDir))) return c.json({ error: 'Menus are answered for Claude Code sessions only' }, 400)
    if (!deps.hasTerminal(key)) return c.json({ error: 'The session has no live terminal' }, 409)
    if (deps.state(key)?.state !== 'permission') return c.json({ error: 'The session is not asking anything' }, 409)
    const menu = parseChoiceMenu((await deps.readScreen(key)) ?? '')
    const option = menu?.options[index]
    if (!menu || !option || option.label !== body.label) return c.json({ error: 'The menu changed; read it again' }, 409)
    if (menu.multi || option.typed) return c.json({ error: 'Answer this one on the Mac' }, 409)
    const labels = menu.options.map(o => o.label).join('\n')
    const keys = keysToReach(menu.selected, index)
    if (keys && !deps.write(key, keys)) return c.json({ error: 'The session has no live terminal' }, 409)
    const deadline = Date.now() + choiceTimeoutMs
    for (;;) {
      const now = parseChoiceMenu((await deps.readScreen(key)) ?? '')
      if (!now || now.options.map(o => o.label).join('\n') !== labels) return c.json({ error: 'The menu changed; read it again' }, 409)
      if (now.selected === index) break
      if (Date.now() >= deadline) return c.json({ error: 'The selection did not move; nothing was picked' }, 409)
      await sleep(choicePollMs)
    }
    if (!deps.write(key, '\r')) return c.json({ error: 'The session has no live terminal' }, 409)
    return c.json({ ok: true, option })
  })

  // Allow, Deny or Allow for this session: the option is read off the screen right before its digit is typed
  app.post('/permission/:project/:sessionDir', async (c) => {
    const { project, sessionDir } = c.req.param()
    const key = keyOf(project, sessionDir)
    const body = await c.req.json<{ answer?: unknown }>().catch(() => ({} as { answer?: unknown }))
    const answer = body.answer as PermissionAnswer
    if (!ANSWERS.has(answer)) return c.json({ error: 'answer must be allow, deny or allow-session' }, 400)
    if (!isClaude(deps.session(project, sessionDir))) return c.json({ error: 'Permissions are answered for Claude Code sessions only' }, 400)
    if (!deps.hasTerminal(key)) return c.json({ error: 'The session has no live terminal' }, 409)
    if (deps.state(key)?.state !== 'permission') return c.json({ error: 'The session is not asking for a permission' }, 409)
    const screen = await deps.readScreen(key)
    const prompt = screen ? parsePermissionPrompt(screen) : null
    if (!prompt) return c.json({ error: 'The prompt is gone' }, 409)
    const option = optionFor(answer, prompt.options)
    if (!option) return c.json({ error: 'The prompt has no such option' }, 409)
    if (!deps.write(key, option.key)) return c.json({ error: 'The session has no live terminal' }, 409)
    return c.json({ ok: true, option })
  })

  // the session's Remote Control link, for the Claude app signed in to the session's account; a link already
  // on screen is reused, else /remote-control is typed and the screen watched for the link
  app.post('/remote-control/:project/:sessionDir', async (c) => {
    const { project, sessionDir } = c.req.param()
    const key = keyOf(project, sessionDir)
    const session = deps.session(project, sessionDir)
    if (!isClaude(session)) return c.json({ error: 'Remote Control is for Claude Code sessions only' }, 400)
    if (!deps.hasTerminal(key)) return c.json({ error: 'The session has no live terminal' }, 409)
    const account = session?.account ?? null
    const before = (await deps.readScreen(key)) ?? ''
    const existing = findRemoteControlUrl(before)
    if (existing) return c.json({ url: existing, account })
    // the letters would land in the permission dialog
    if (deps.state(key)?.state === 'permission') return c.json({ error: 'The session is asking for a permission' }, 409)
    const echoes = remoteControlEchoes(before)
    if (!deps.typeLine(project, sessionDir, '/remote-control')) return c.json({ error: 'The session has no live terminal' }, 409)
    const deadline = Date.now() + timeoutMs
    let confirmed = false
    while (Date.now() < deadline) {
      await sleep(pollMs)
      const screen = (await deps.readScreen(key)) ?? ''
      const url = findRemoteControlUrl(screen)
      if (url) return c.json({ url, account })
      // the phone's tap is the consent; Enter takes the selected Enable Remote Control, once
      if (!confirmed && remoteControlConfirmation(screen)) {
        confirmed = true
        if (!deps.write(key, '\r')) return c.json({ error: 'The session has no live terminal' }, 409)
        continue
      }
      const problem = remoteControlEchoes(screen) > echoes ? remoteControlProblem(screen) : null
      if (problem) return c.json({ error: problem }, 409)
    }
    return c.json({ error: 'Claude Code did not show a Remote Control link' }, 409)
  })

  return app
}
