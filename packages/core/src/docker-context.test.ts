import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readDockerContext, useDockerContextFor } from './docker-api.js'
import { Infra } from './docker-infra.js'
import { infraRoutes } from './infra-routes.js'

describe('the docker CLI context', () => {
  let home: string
  const ctx = (id: string, name: string, host: string) => {
    mkdirSync(join(home, '.docker', 'contexts', 'meta', id), { recursive: true })
    writeFileSync(join(home, '.docker', 'contexts', 'meta', id, 'meta.json'), JSON.stringify({ Name: name, Endpoints: { docker: { Host: host } } }))
  }
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'dctx-'))
    ctx('a', 'orbstack', 'unix:///h/.orbstack/run/docker.sock')
    ctx('b', 'kiri', 'unix:///h/.kiri/run/docker.sock')
    writeFileSync(join(home, '.docker', 'config.json'), JSON.stringify({ auths: {}, currentContext: 'orbstack' }))
  })
  afterEach(() => rmSync(home, { recursive: true, force: true }))

  it('reads the current context and where it points', () => {
    const r = readDockerContext(home, {})
    expect(r.current).toBe('orbstack')
    expect(r.host).toBe('unix:///h/.orbstack/run/docker.sock')
    expect(r.contexts.map(c => c.name).sort()).toEqual(['kiri', 'orbstack'])
    expect(readDockerContext(home, { DOCKER_CONTEXT: 'kiri' }).host).toBe('unix:///h/.kiri/run/docker.sock')
  })

  it('switches to the context of a socket and keeps the rest of the config', () => {
    expect(useDockerContextFor('/h/.kiri/run/docker.sock', home)).toBe('kiri')
    const config = JSON.parse(readFileSync(join(home, '.docker', 'config.json'), 'utf8'))
    expect(config).toEqual({ auths: {}, currentContext: 'kiri' })
    expect(() => useDockerContextFor('/nowhere.sock', home)).toThrow(/No docker context/)
  })

  it('says through Infra whether the CLI points at its runtime, and fixes it', async () => {
    const infra = new Infra({
      settingsFile: join(home, 'infra.json'), socket: { runtime: 'kiri', path: '/h/.kiri/run/docker.sock' },
      call: async (req) => (req.path === '/system/df' ? {} : []), sessions: () => [], projects: () => ({}),
      readContext: () => readDockerContext(home, {}), useContext: (p) => useDockerContextFor(p, home),
    })
    const app = infraRoutes(infra)
    expect(((await (await app.request('/status')).json()) as { cli: unknown }).cli).toEqual({ current: 'orbstack', host: 'unix:///h/.orbstack/run/docker.sock', matches: false, fixable: true })
    expect(await (await app.request('/use-context', { method: 'POST' })).json()).toEqual({ context: 'kiri' })
    expect(((await (await app.request('/status')).json()) as { cli: { matches: boolean } }).cli.matches).toBe(true)
  })
})
