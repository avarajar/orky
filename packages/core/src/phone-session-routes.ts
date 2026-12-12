import { Hono } from 'hono'
import type { SessionStateEntry } from './session-state.js'
import { readConversation } from './conversation.js'

// What the phone does with one session, mounted under /api/cw: read its conversation. The phone gateway
// allowlists these routes; the Mac's console may use them too.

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

  return app
}
