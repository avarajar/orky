import { describe, it, expect, vi, afterEach } from 'vitest'
import { mkdtempSync, rmSync, statSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PhoneDevices } from './phone-devices.js'
import { PushNotifier, pushLabel, type PushSubscriptionJSON } from './push.js'
import type { SessionStateEntry } from './session-state.js'

const dirs: string[] = []
afterEach(() => { vi.useRealTimers(); for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }) })

const sub = (n: number): PushSubscriptionJSON => ({ endpoint: `https://push.example.test/${n}`, keys: { p256dh: 'p', auth: 'a' } })
const entry = (state: SessionStateEntry['state'], since: number): SessionStateEntry => ({ state, since, confidence: 1, source: 'hook' })

function setup(gone = new Set<string>()) {
  vi.useFakeTimers()
  const dir = mkdtempSync(join(tmpdir(), 'forge-push-')); dirs.push(dir)
  const devices = new PhoneDevices({ file: join(dir, 'devices.json') })
  const { code } = devices.newCode()
  const paired = devices.redeem(code, 'Android phone')
  if ('error' in paired) throw new Error('pairing failed')
  devices.setSubscription(paired.device.id, sub(1))
  const sent: Array<{ endpoint: string; payload: unknown }> = []
  const notifier = new PushNotifier({
    file: join(dir, 'push.json'),
    devices,
    label: (key) => key.split('::')[1]!,
    send: async (s, payload) => { sent.push({ endpoint: s.endpoint, payload: JSON.parse(payload) }); return { gone: gone.has(s.endpoint) } },
  })
  return { dir, devices, notifier, sent, id: paired.device.id }
}

describe('PushNotifier', () => {
  it('sends once for a session that starts waiting, with its label and no other text', async () => {
    const { notifier, sent } = setup()
    notifier.onState('app::task-1', entry('waiting', 10), entry('working', 1))
    await vi.advanceTimersByTimeAsync(10_000)
    expect(sent).toEqual([{ endpoint: 'https://push.example.test/1', payload: { title: 'task-1', body: 'is waiting for you', url: '/phone/s/app/task-1' } }])
  })

  it('coalesces changes within 10 s into one notification, the last one winning', async () => {
    const { notifier, sent } = setup()
    notifier.onState('app::task-1', entry('waiting', 10), entry('working', 1))
    notifier.onState('app::task-1', entry('permission', 20), entry('working', 15))
    await vi.advanceTimersByTimeAsync(10_000)
    expect(sent).toHaveLength(1)
    expect(sent[0]!.payload).toMatchObject({ body: 'needs a permission' })
  })

  it('does not send for a session seen for the first time or one that went back to work', async () => {
    const { notifier, sent } = setup()
    notifier.onState('app::task-1', entry('waiting', 10), undefined)
    notifier.onState('app::task-2', entry('working', 10), entry('waiting', 1))
    await vi.advanceTimersByTimeAsync(10_000)
    expect(sent).toEqual([])
  })

  it('drops a subscription the push service reports gone', async () => {
    const { notifier, devices } = setup(new Set(['https://push.example.test/1']))
    notifier.onState('app::task-1', entry('waiting', 10), entry('working', 1))
    await vi.advanceTimersByTimeAsync(10_000)
    expect(devices.subscriptions()).toEqual([])
  })

  it('says how many comments are new and where, never what they say', async () => {
    const { notifier, sent } = setup()
    await notifier.onUpdates('app::task-1', [{ where: 'PR #7' }, { where: 'PR #7' }, { where: 'ABC-12' }])
    expect(sent[0]!.payload).toEqual({ title: 'task-1', body: '3 new comments on PR #7 and ABC-12', url: '/phone/s/app/task-1?updates=1' })
    await notifier.onUpdates('app::task-1', [{ where: 'PR #7' }])
    expect(sent[1]!.payload).toMatchObject({ body: '1 new comment on PR #7' })
    await notifier.onUpdates('app::task-1', [{ where: 'ABC-12', kind: 'edit' }, { where: 'ABC-12', kind: 'status' }])
    expect(sent[2]!.payload).toMatchObject({ body: 'An edited description and a new status on ABC-12' })
    await notifier.onUpdates('app::task-1', [])
    expect(sent).toHaveLength(3)
  })

  it('creates its keys once, readable only by the owner', () => {
    const { dir, notifier } = setup()
    const key = notifier.publicKey()
    expect(key).toMatch(/^[A-Za-z0-9_-]{80,}$/)
    expect(statSync(join(dir, 'push.json')).mode & 0o777).toBe(0o600)
    const again = new PushNotifier({ file: join(dir, 'push.json'), devices: new PhoneDevices({ file: join(dir, 'devices.json') }), label: (k) => k })
    expect(again.publicKey()).toBe(key)
    expect(JSON.parse(readFileSync(join(dir, 'push.json'), 'utf-8')).privateKey).toBeTruthy()
  })
})

describe('PhoneDevices subscriptions', () => {
  it('keeps one subscription per device and forgets it on revoke', () => {
    const { devices, id } = setup()
    devices.setSubscription(id, sub(2))
    expect(devices.subscriptions()).toEqual([{ deviceId: id, subscription: sub(2) }])
    devices.revoke(id)
    expect(devices.subscriptions()).toEqual([])
  })
})

describe('pushLabel', () => {
  it('names a session by its ticket or pull request, never by the words of its task', () => {
    expect(pushLabel({ project: 'app', type: 'task', task: 'ABC-123' }, 'task-ABC-123')).toBe('ABC-123')
    expect(pushLabel({ project: 'app', type: 'review', pr: '88' }, 'review-pr-88')).toBe('app · PR #88')
    expect(pushLabel({ project: 'app', type: 'task', task: 'export the client list of Acme to CSV' }, 'task-export-the-client-list')).toBe('app · task')
    expect(pushLabel(undefined, 'task-x')).toBe('A session')
  })
})
