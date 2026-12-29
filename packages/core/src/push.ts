import { existsSync, readFileSync } from 'node:fs'
import { writePrivateFile } from './private-file.js'
import * as webpush from 'web-push'
import type { AutoApproveView } from './cw-types.js'
import type { PhoneDevices, PushSubscriptionJSON } from './phone-devices.js'
import type { SessionStateEntry } from './session-state.js'
import type { SessionUpdate } from './session-updates.js'

export type { PushSubscriptionJSON } from './phone-devices.js'

// Web push to paired phones when a session starts needing the user. The payload passes through the browser
// maker's push service (Google for Chrome on Android), encrypted, and says only which session and why.

const COALESCE_MS = 10_000
// VAPID asks for a contact; the project's own page, never the user's address
const VAPID_SUBJECT = 'https://github.com/avarajar/orky'

interface Keys { publicKey: string; privateKey: string }

export interface PushNotifierOptions {
  file: string
  devices: PhoneDevices
  label: (key: string) => string
  // sends one payload; gone: the service says the subscription no longer exists
  send?: (subscription: PushSubscriptionJSON, payload: string, keys: Keys) => Promise<{ gone: boolean }>
}

const BODIES: Partial<Record<SessionStateEntry['state'], string>> = {
  permission: 'needs a permission',
  waiting: 'is waiting for you',
}

const AUTO_APPROVE_BODIES: Partial<Record<AutoApproveView['state'], string>> = {
  approved: 'was approved: your changes are in',
  missing: 'has changes, but not all you asked for',
  error: 'could not be checked for your changes',
}

const sendWithWebPush = async (subscription: PushSubscriptionJSON, payload: string, keys: Keys): Promise<{ gone: boolean }> => {
  try {
    await webpush.sendNotification(subscription, payload, { vapidDetails: { subject: VAPID_SUBJECT, ...keys }, TTL: 3600 })
    return { gone: false }
  } catch (err) {
    const status = (err as { statusCode?: number }).statusCode
    return { gone: status === 404 || status === 410 }
  }
}

function readOrCreateKeys(file: string): Keys {
  if (existsSync(file)) {
    try {
      const raw = JSON.parse(readFileSync(file, 'utf-8')) as Partial<Keys>
      if (typeof raw.publicKey === 'string' && typeof raw.privateKey === 'string') return { publicKey: raw.publicKey, privateKey: raw.privateKey }
    } catch { /* made again below */ }
  }
  const keys = webpush.generateVAPIDKeys()
  writePrivateFile(file, JSON.stringify(keys, null, 2))
  return keys
}

export class PushNotifier {
  private keys: Keys | null = null
  private readonly pending = new Map<string, { entry: SessionStateEntry; timer: ReturnType<typeof setTimeout> }>()
  private readonly send: NonNullable<PushNotifierOptions['send']>

  constructor(private readonly o: PushNotifierOptions) {
    this.send = o.send ?? sendWithWebPush
  }

  publicKey(): string {
    this.keys ??= readOrCreateKeys(this.o.file)
    return this.keys.publicKey
  }

  // wired to StateTracker's onChange: a session that starts needing the user, not one seen for the first time
  onState(key: string, entry: SessionStateEntry, prev: SessionStateEntry | undefined): void {
    const urgent = !!BODIES[entry.state] && !!prev && (prev.state !== entry.state || prev.since !== entry.since)
    const waiting = this.pending.get(key)
    if (!urgent) {
      // back to work before the notification went out: nothing to say
      if (waiting) { clearTimeout(waiting.timer); this.pending.delete(key) }
      return
    }
    if (waiting) { waiting.entry = entry; return }
    const timer = setTimeout(() => { void this.flush(key) }, COALESCE_MS)
    timer.unref?.()
    this.pending.set(key, { entry, timer })
  }

  dispose(): void {
    for (const { timer } of this.pending.values()) clearTimeout(timer)
    this.pending.clear()
  }

  // new comments, or a changed description or title, on a session's ticket, page or pull requests: how many,
  // of what kind and where, never what they say
  onUpdates(key: string, updates: Array<{ where: string; kind?: SessionUpdate['kind'] }>): Promise<void> {
    if (!updates.length) return Promise.resolve()
    const places = [...new Set(updates.map(u => u.where))]
    const where = places.length > 2 ? `${places.slice(0, 2).join(', ')} and more` : places.join(' and ')
    const comments = updates.filter(u => !u.kind || u.kind === 'comment').length
    const parts = [
      comments ? `${comments} new comment${comments === 1 ? '' : 's'}` : '',
      updates.some(u => u.kind === 'edit') ? 'an edited description' : '',
      updates.some(u => u.kind === 'title') ? 'a new title' : '',
    ].filter(Boolean)
    const what = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]
    return this.deliver(key, `${what[0].toUpperCase()}${what.slice(1)} on ${where}`, '?updates=1')
  }

  // what became of a review's automatic approval, never what the comments say
  onAutoApprove(key: string, state: AutoApproveView['state']): Promise<void> {
    const body = AUTO_APPROVE_BODIES[state]
    return body ? this.deliver(key, body) : Promise.resolve()
  }

  private async flush(key: string): Promise<void> {
    const item = this.pending.get(key)
    this.pending.delete(key)
    const body = item && BODIES[item.entry.state]
    if (body) await this.deliver(key, body)
  }

  private async deliver(key: string, body: string, query = ''): Promise<void> {
    const targets = this.o.devices.subscriptions()
    if (!targets.length) return
    const sep = key.indexOf('::')
    const url = `/phone/s/${encodeURIComponent(key.slice(0, sep))}/${encodeURIComponent(key.slice(sep + 2))}${query}`
    const payload = JSON.stringify({ title: this.o.label(key), body, url })
    this.publicKey()
    await Promise.all(targets.map(async ({ subscription }) => {
      const { gone } = await this.send(subscription, payload, this.keys!)
      if (gone) this.o.devices.dropSubscription(subscription.endpoint)
    }))
  }
}

const TICKET = /^[A-Z][A-Z0-9]{1,9}-\d{1,7}$/

// a notification's title: a ticket id or a pull request, else the project and kind of session. A task's own
// words can be a client's request, and the title passes through the push service
export function pushLabel(session: { project: string; type: string; task?: string; pr?: string } | undefined, _sessionDir: string): string {
  if (!session) return 'A session'
  if (session.task && TICKET.test(session.task)) return session.task
  if (session.pr && /^\d+$/.test(session.pr)) return `${session.project} · PR #${session.pr}`
  return `${session.project} · ${session.type}`
}
