import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import type { Runner } from './task-review.js'

// The Tailscale CLI: the Mac's tailnet address and name, and the `tailscale serve` entry that puts HTTPS
// in front of Orky's phone listener. The Mac App Store app ships the CLI inside the bundle only.

const APP_BUNDLE_BIN = '/Applications/Tailscale.app/Contents/MacOS/Tailscale'

export function tailscaleBin(exists: (p: string) => boolean = existsSync, env: NodeJS.ProcessEnv = process.env): string {
  for (const dir of (env.PATH ?? '').split(delimiter)) {
    if (!dir) continue
    const candidate = join(dir, 'tailscale')
    if (exists(candidate)) return candidate
  }
  return APP_BUNDLE_BIN
}

export interface TailscaleCli { bin: string; socket: string | null }

export const USER_DAEMON_SOCKET = ['.forge', 'tailscale', 'tailscaled.sock']

export function tailscaleCli(o: { exists?: (p: string) => boolean; env?: NodeJS.ProcessEnv; home?: string } = {}): TailscaleCli {
  const exists = o.exists ?? existsSync
  const env = o.env ?? process.env
  const userSocket = join(o.home ?? homedir(), ...USER_DAEMON_SOCKET)
  const socket = env.FORGE_TAILSCALE_SOCKET || (exists(userSocket) ? userSocket : null)
  return { bin: tailscaleBin(exists, env), socket }
}

const cliArgs = (cli: TailscaleCli, args: string[]) => (cli.socket ? [`--socket=${cli.socket}`, ...args] : args)
const call = (run: Runner, cli: TailscaleCli, args: string[]) => run(cli.bin, cliArgs(cli, args), homedir())

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/
const firstLine = (text: string) => text.trim().split('\n')[0]?.trim() ?? ''

export interface TailscaleState { installed: boolean; ip: string | null; dnsName: string | null; userspace: boolean; error?: string }

export async function readTailscale(run: Runner, cli: TailscaleCli = tailscaleCli()): Promise<TailscaleState> {
  const [ip, status] = await Promise.all([call(run, cli, ['ip', '-4']), call(run, cli, ['status', '--json'])])
  if (ip.code === 127 && ip.stderr === 'ENOENT') return { installed: false, ip: null, dnsName: null, userspace: false }
  let dnsName: string | null = null
  let userspace = false
  if (status.code === 0) {
    try {
      const parsed = JSON.parse(status.stdout) as { TUN?: unknown; Self?: { DNSName?: unknown } }
      const name = parsed.Self?.DNSName
      if (typeof name === 'string' && name) dnsName = name.replace(/\.$/, '')
      userspace = parsed.TUN === false
    } catch {}
  }
  const address = ip.code === 0 ? firstLine(ip.stdout) : ''
  if (IPV4.test(address)) return { installed: true, ip: address, dnsName, userspace }
  return { installed: true, ip: null, dnsName, userspace, error: firstLine(ip.stderr || ip.stdout) || 'Tailscale gave no IPv4 address' }
}

export function serveTarget(ip: string, port: number): string {
  return `http://${ip}:${port}`
}

// `Web` is keyed by "<host>:<port>", each with handlers by path; the root handler's Proxy is the target
export async function readServe(run: Runner, cli: TailscaleCli = tailscaleCli()): Promise<{ https443: string | null }> {
  const result = await call(run, cli, ['serve', 'status', '--json'])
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

export async function startServe(run: Runner, target: string, cli: TailscaleCli = tailscaleCli()): Promise<{ ok: boolean; error?: string }> {
  const result = await call(run, cli, serveArgs(target))
  return result.code === 0 ? { ok: true } : { ok: false, error: firstLine(result.stderr || result.stdout) || 'tailscale serve failed' }
}

export async function stopServe(run: Runner, cli: TailscaleCli = tailscaleCli()): Promise<{ ok: boolean; error?: string }> {
  const result = await call(run, cli, ['serve', '--https=443', 'off'])
  return result.code === 0 ? { ok: true } : { ok: false, error: firstLine(result.stderr || result.stdout) || 'tailscale serve failed' }
}

export function serveCommand(target: string, cli: TailscaleCli = tailscaleCli()): string {
  return ['tailscale', ...cliArgs(cli, serveArgs(target))].join(' ')
}
