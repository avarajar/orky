import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import type { Runner } from './task-review.js'

// The Tailscale CLI: the Mac's tailnet address and name, and the `tailscale serve` entry that puts HTTPS
// in front of Orky's phone listener. The Mac App Store app ships the CLI inside the bundle only.

const APP_BUNDLE_BIN = '/Applications/Tailscale.app/Contents/MacOS/Tailscale'

export function tailscaleBin(exists: (p: string) => boolean = existsSync): string {
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    if (!dir) continue
    const candidate = join(dir, 'tailscale')
    if (exists(candidate)) return candidate
  }
  return APP_BUNDLE_BIN
}

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/
const firstLine = (text: string) => text.trim().split('\n')[0]?.trim() ?? ''

export async function readTailscale(run: Runner, bin = tailscaleBin()): Promise<{ installed: boolean; ip: string | null; dnsName: string | null; error?: string }> {
  const [ip, status] = await Promise.all([
    run(bin, ['ip', '-4'], homedir()),
    run(bin, ['status', '--json'], homedir()),
  ])
  if (ip.code === 127 && ip.stderr === 'ENOENT') return { installed: false, ip: null, dnsName: null }
  let dnsName: string | null = null
  if (status.code === 0) {
    try {
      const name = (JSON.parse(status.stdout) as { Self?: { DNSName?: unknown } }).Self?.DNSName
      if (typeof name === 'string' && name) dnsName = name.replace(/\.$/, '')
    } catch {}
  }
  const address = ip.code === 0 ? firstLine(ip.stdout) : ''
  if (IPV4.test(address)) return { installed: true, ip: address, dnsName }
  return { installed: true, ip: null, dnsName, error: firstLine(ip.stderr || ip.stdout) || 'Tailscale gave no IPv4 address' }
}

export function serveTarget(ip: string, port: number): string {
  return `http://${ip}:${port}`
}

// `Web` is keyed by "<host>:<port>", each with handlers by path; the root handler's Proxy is the target
export async function readServe(run: Runner, bin = tailscaleBin()): Promise<{ https443: string | null }> {
  const result = await run(bin, ['serve', 'status', '--json'], homedir())
  if (result.code !== 0) return { https443: null }
  try {
    const parsed = JSON.parse(result.stdout || '{}') as { Web?: Record<string, { Handlers?: Record<string, { Proxy?: unknown }> }> }
    for (const [hostPort, web] of Object.entries(parsed.Web ?? {})) {
      if (!hostPort.endsWith(':443')) continue
      const proxy = web.Handlers?.['/']?.Proxy
      if (typeof proxy === 'string' && proxy) return { https443: proxy }
    }
  } catch {}
  return { https443: null }
}

const serveArgs = (target: string) => ['serve', '--bg', '--https=443', target]

export async function startServe(run: Runner, target: string, bin = tailscaleBin()): Promise<{ ok: boolean; error?: string }> {
  const result = await run(bin, serveArgs(target), homedir())
  return result.code === 0 ? { ok: true } : { ok: false, error: firstLine(result.stderr || result.stdout) || 'tailscale serve failed' }
}

export async function stopServe(run: Runner, bin = tailscaleBin()): Promise<{ ok: boolean; error?: string }> {
  const result = await run(bin, ['serve', '--https=443', 'off'], homedir())
  return result.code === 0 ? { ok: true } : { ok: false, error: firstLine(result.stderr || result.stdout) || 'tailscale serve failed' }
}

export function serveCommand(target: string): string {
  return ['tailscale', ...serveArgs(target)].join(' ')
}
