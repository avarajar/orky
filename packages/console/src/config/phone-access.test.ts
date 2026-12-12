import { describe, it, expect } from 'vitest'
import type { PhoneStatus } from '@forge-dev/core'
import { awakeLine, phoneSteps, waitingHoursText } from './phone-access.js'

const MIN = 60_000

const awake = (over: Partial<PhoneStatus['keepAwake']> = {}): PhoneStatus['keepAwake'] => ({
  enabled: true, mode: 'sessions', waitingHours: 2, batteryWhileWorking: false, onPower: true, holding: false, until: null, reason: null, running: 0, ...over,
})

// made-up tailnet values
const base = (over: Partial<PhoneStatus> = {}): PhoneStatus => ({
  enabled: false,
  listening: null,
  tailscale: { installed: true, ip: '100.101.102.103', dnsName: 'studio-mac.example-tailnet.ts.net', userspace: false },
  serve: { configured: false, owned: false, command: 'tailscale serve --bg --https=443 http://100.101.102.103:3001' },
  phoneUrl: null,
  keepAwake: awake({ enabled: false }),
  devices: [],
  ...over,
})

const done = (status: PhoneStatus) => Object.fromEntries(phoneSteps(status).map(s => [s.id, s.done]))

describe('phoneSteps', () => {
  it('lists the steps in order', () => {
    expect(phoneSteps(base()).map(s => s.id)).toEqual(['tailscale', 'listener', 'serve', 'pair'])
  })

  it('asks to install Tailscale when it is missing', () => {
    const steps = phoneSteps(base({ tailscale: { installed: false, ip: null, dnsName: null, userspace: false }, serve: { configured: false, owned: false, command: null } }))
    expect(steps[0]).toMatchObject({ id: 'tailscale', done: false })
    expect(steps[0].text).toMatch(/Install Tailscale/)
    expect(done(base({ tailscale: { installed: false, ip: null, dnsName: null, userspace: false } }))).toEqual({ tailscale: false, listener: false, serve: false, pair: false })
  })

  it('asks to connect when Tailscale is installed without an address', () => {
    const steps = phoneSteps(base({ tailscale: { installed: true, ip: null, dnsName: null, userspace: false } }))
    expect(steps[0].done).toBe(false)
    expect(steps[0].text).toMatch(/connect/i)
  })

  it('marks Tailscale done and asks to turn phone access on', () => {
    const steps = phoneSteps(base())
    expect(steps[0]).toMatchObject({ done: true })
    expect(steps[0].text).toContain('100.101.102.103')
    expect(steps[1]).toMatchObject({ id: 'listener', done: false, text: 'Turn on Phone access' })
  })

  it('offers the serve command once listening', () => {
    const status = base({ enabled: true, listening: { host: '100.101.102.103', port: 3001 }, phoneUrl: 'http://100.101.102.103:3001' })
    const steps = phoneSteps(status)
    expect(steps[1]).toMatchObject({ done: true })
    expect(steps[1].text).toContain('100.101.102.103:3001')
    expect(steps[2]).toMatchObject({ id: 'serve', done: false, command: 'tailscale serve --bg --https=443 http://100.101.102.103:3001' })
  })

  it('says the phone needs HTTPS when Tailscale runs in userspace', () => {
    const status = base({
      enabled: true, listening: { host: '127.0.0.1', port: 3001 }, phoneUrl: null,
      tailscale: { installed: true, ip: '100.101.102.103', dnsName: 'studio-mac.example-tailnet.ts.net', userspace: true },
      serve: { configured: false, owned: false, command: 'tailscale --socket=/s/ts.sock serve --bg --https=443 http://127.0.0.1:3001' },
    })
    const steps = phoneSteps(status)
    expect(steps[0].text).toBe('Tailscale is connected in userspace mode (100.101.102.103)')
    expect(steps[1].text).toBe('Phone access is on, on this Mac only until HTTPS is set up')
    expect(steps[2].text).toMatch(/^Set up HTTPS: in userspace mode it is the only way the phone reaches this Mac/)
  })

  it('shows the HTTPS address when serve is set up, and no command', () => {
    const status = base({
      enabled: true, listening: { host: '100.101.102.103', port: 3001 }, phoneUrl: 'https://studio-mac.example-tailnet.ts.net',
      serve: { configured: true, owned: true, command: 'tailscale serve --bg --https=443 http://100.101.102.103:3001' },
    })
    const serve = phoneSteps(status)[2]
    expect(serve.done).toBe(true)
    expect(serve.text).toContain('https://studio-mac.example-tailnet.ts.net')
    expect(serve.command).toBeUndefined()
  })

  it('counts paired phones', () => {
    const device = { id: 'a', name: 'iPhone', createdAt: 0, lastSeen: 0 }
    expect(phoneSteps(base())[3]).toMatchObject({ id: 'pair', done: false, text: 'Pair a phone' })
    expect(phoneSteps(base({ devices: [device] }))[3]).toMatchObject({ done: true, text: '1 phone paired' })
    expect(phoneSteps(base({ devices: [device, { ...device, id: 'b' }] }))[3].text).toBe('2 phones paired')
  })
})

describe('awakeLine', () => {
  const now = 10 * 60 * MIN

  it('says off when keep-awake is off', () => {
    expect(awakeLine(awake({ enabled: false, running: 3 }), now)).toBe('off')
  })

  it('says the Mac will sleep on battery', () => {
    expect(awakeLine(awake({ onPower: false, running: 2 }), now)).toBe('on battery · will sleep')
  })

  it('counts running sessions on power', () => {
    expect(awakeLine(awake({ holding: true, running: 3, until: now + 20 * MIN, reason: 'orky::task-142' }), now)).toBe('on power · awake while 3 run')
  })

  it('says how long it stays awake for a waiting session', () => {
    expect(awakeLine(awake({ holding: true, until: now + 80 * MIN, reason: 'orky::task-142' }), now)).toBe('awake 1 h 20 m more for task-142')
    expect(awakeLine(awake({ holding: true, until: now + 45 * MIN, reason: 'orky::task-142' }), now)).toBe('awake 45 m more for task-142')
    expect(awakeLine(awake({ holding: true, until: now + 2 * 60 * MIN, reason: 'orky::task-142' }), now)).toBe('awake 2 h more for task-142')
    expect(awakeLine(awake({ holding: true, until: now + 20_000, reason: 'orky::task-142' }), now)).toBe('awake 1 m more for task-142')
  })

  it('says the Mac sleeps as usual when nothing needs it', () => {
    expect(awakeLine(awake(), now)).toBe('on power · sleeps when idle')
  })

  it('says it stays awake in always mode, and still sleeps on battery', () => {
    expect(awakeLine(awake({ mode: 'always', holding: true }), now)).toBe('on power · always awake')
    expect(awakeLine(awake({ mode: 'always', onPower: false }), now)).toBe('on battery · will sleep')
  })

  it('holds for a waiting session with no limit until it is answered', () => {
    expect(awakeLine(awake({ waitingHours: null, holding: true, until: null, reason: 'orky::task-142' }), now)).toBe('awake while task-142 waits on you')
  })
})

describe('awakeLine on battery', () => {
  it('stays awake while sessions run when asked to, else sleeps', () => {
    expect(awakeLine(awake({ onPower: false, batteryWhileWorking: true, running: 2, holding: true }), 0)).toBe('on battery · awake while 2 run')
    expect(awakeLine(awake({ onPower: false, batteryWhileWorking: true, running: 0 }), 0)).toBe('on battery · will sleep')
  })
})

describe('waitingHoursText', () => {
  it('names the hours, or no limit', () => {
    expect(waitingHoursText(2)).toBe('2 h')
    expect(waitingHoursText(null)).toBe('No limit')
  })
})
