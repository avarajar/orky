import { Hono } from 'hono'
import type { SessionStateEntry } from './session-state.js'
import { readConversation } from './conversation.js'
import { optionFor, parsePermissionPrompt, type PermissionAnswer } from './permission-prompt.js'

// What the phone does with one session, mounted under /api/cw: read its conversation, reply to it and
// answer its permission prompt. The phone gateway allowlists these routes; the Mac's console may use them too.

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
  // the session's Claude Code transcript, when one is known
  transcript: (key: string) => string | null
}

const REPLY_MAX = 4000
const ANSWERS = new Set<PermissionAnswer>(['allow', 'deny', 'allow-session'])

// newlines stay (Claude Code's prompt takes them as new lines); every other control key, Esc included, is dropped
export const replyText = (text: string) => text.replace(/\r\n?/g, '\n').replace(/[\x00-\x09\x0b-\x1f\x7f]/g, '')

const keyOf = (project: string, sessionDir: string) => `${project}::${sessionDir}`

// sessions written before CW knew harnesses run Claude Code
const isClaude = (s: PhoneSessionInfo | null) => (s?.harness ?? 'claude') === 'claude'

export function phoneSessionRoutes(deps: PhoneSessionDeps): Hono {
  const app = new Hono()

  // the session's conversation from its transcript; ?after=<cursor> answers only newer items
  app.get('/conversation/:project/:sessionDir', async (c) => {
    const { project, sessionDir } = c.req.param()
    if (!isClaude(deps.session(project, sessionDir))) return c.json({ error: 'The conversation is shown for Claude Code sessions' }, 400)
    const path = deps.transcript(keyOf(project, sessionDir))
    const conversation = path ? await readConversation(path, { after: c.req.query('after') || undefined }) : null
    if (!conversation) return c.json({ error: 'No conversation known for this session yet' }, 404)
    return c.json(conversation)
  })

  // the user's answer, typed into the session's prompt with Enter
  app.post('/reply/:project/:sessionDir', async (c) => {
    const { project, sessionDir } = c.req.param()
    const body = await c.req.json<{ text?: unknown }>().catch(() => ({} as { text?: unknown }))
    const text = typeof body.text === 'string' ? replyText(body.text).trim() : ''
    if (!text || text.length > REPLY_MAX) return c.json({ error: `A reply of 1 to ${REPLY_MAX} characters is required` }, 400)
    if (!isClaude(deps.session(project, sessionDir))) return c.json({ error: 'Replies go to Claude Code sessions only' }, 400)
    if (deps.state(keyOf(project, sessionDir))?.state === 'permission') return c.json({ error: 'The session is asking for a permission' }, 409)
    if (!deps.typeLine(project, sessionDir, text)) return c.json({ error: 'The session has no live terminal' }, 409)
    return c.json({ ok: true })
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

  return app
}
