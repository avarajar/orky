import { describe, it, expect } from 'vitest'
import type { Runner, RunResult } from './task-review.js'
import { readServe, readTailscale, serveCommand, serveTarget, startServe, stopServe, tailscaleBin } from './tailscale.js'

// made-up tailnet names; the shapes follow `tailscale status --json` and `tailscale serve status --json`
const STATUS_JSON = JSON.stringify({
  BackendState: 'Running',
  Self: { HostName: 'studio-mac', DNSName: 'studio-mac.example-tailnet.ts.net.', TailscaleIPs: ['100.101.102.103', 'fd7a:115c:a1e0::1'] },
})

const SERVE_JSON = JSON.stringify({
  TCP: { '443': { HTTPS: true } },
  Web: {
    'studio-mac.example-tailnet.ts.net:443': { Handlers: { '/': { Proxy: 'http://100.101.102.103:3001' } } },
  },
})

function fakeRunner(answers: Record<string, RunResult>): Runner & { calls: Array<{ bin: string; args: string[] }> } {
  const calls: Array<{ bin: string; args: string[] }> = []
  const run = (async (bin: string, args: string[]) => {
    calls.push({ bin, args })
    return answers[args.join(' ')] ?? { code: 1, stdout: '', stderr: 'unexpected' }
  }) as Runner & { calls: typeof calls }
  run.calls = calls
  return run
}

const ok = (stdout: string): RunResult => ({ code: 0, stdout, stderr: '' })

describe('tailscaleBin', () => {
  it('uses tailscale on PATH, else the app bundle', () => {
    const onPath = tailscaleBin((p) => p.endsWith('/tailscale') && !p.startsWith('/Applications'))
    expect(onPath).toMatch(/\/tailscale$/)
    expect(onPath.startsWith('/Applications')).toBe(false)
    expect(tailscaleBin(() => false)).toBe('/Applications/Tailscale.app/Contents/MacOS/Tailscale')
  })
})

describe('readTailscale', () => {
  it('reads the IP and the DNS name', async () => {
    const run = fakeRunner({ 'ip -4': ok('100.101.102.103\n'), 'status --json': ok(STATUS_JSON) })
    expect(await readTailscale(run, 'tailscale')).toEqual({ installed: true, ip: '100.101.102.103', dnsName: 'studio-mac.example-tailnet.ts.net' })
  })

  it('reports not installed on ENOENT', async () => {
    const run = fakeRunner({ 'ip -4': { code: 127, stdout: '', stderr: 'ENOENT' }, 'status --json': { code: 127, stdout: '', stderr: 'ENOENT' } })
    expect(await readTailscale(run, 'tailscale')).toEqual({ installed: false, ip: null, dnsName: null })
  })

  it('reports why there is no IP when Tailscale is stopped', async () => {
    const run = fakeRunner({ 'ip -4': { code: 1, stdout: '', stderr: 'Tailscale is stopped.\n' }, 'status --json': { code: 1, stdout: '', stderr: 'Tailscale is stopped.' } })
    expect(await readTailscale(run, 'tailscale')).toEqual({ installed: true, ip: null, dnsName: null, error: 'Tailscale is stopped.' })
  })
})

describe('serve', () => {
  it('reads the 443 target', async () => {
    expect(await readServe(fakeRunner({ 'serve status --json': ok(SERVE_JSON) }), 'tailscale')).toEqual({ https443: 'http://100.101.102.103:3001' })
    expect(await readServe(fakeRunner({ 'serve status --json': ok('{}') }), 'tailscale')).toEqual({ https443: null })
    expect(await readServe(fakeRunner({}), 'tailscale')).toEqual({ https443: null })
  })

  it('builds the exact args for start and stop', async () => {
    const run = fakeRunner({ 'serve --bg --https=443 http://100.101.102.103:3001': ok(''), 'serve --https=443 off': ok('') })
    expect(serveTarget('100.101.102.103', 3001)).toBe('http://100.101.102.103:3001')
    expect(await startServe(run, 'http://100.101.102.103:3001', 'tailscale')).toEqual({ ok: true })
    expect(await stopServe(run, 'tailscale')).toEqual({ ok: true })
    expect(run.calls).toEqual([
      { bin: 'tailscale', args: ['serve', '--bg', '--https=443', 'http://100.101.102.103:3001'] },
      { bin: 'tailscale', args: ['serve', '--https=443', 'off'] },
    ])
  })

  it('passes on the error when serve fails', async () => {
    const run = fakeRunner({ 'serve --bg --https=443 http://100.101.102.103:3001': { code: 1, stdout: '', stderr: 'Serve is not enabled on your tailnet.\n' } })
    expect(await startServe(run, 'http://100.101.102.103:3001', 'tailscale')).toEqual({ ok: false, error: 'Serve is not enabled on your tailnet.' })
  })

  it('shows the command the user would type', () => {
    expect(serveCommand('http://100.101.102.103:3001')).toBe('tailscale serve --bg --https=443 http://100.101.102.103:3001')
  })
})
