import { describe, it, expect, vi } from 'vitest'
import type { CWDoctor, CWDoctorCell } from './cw-types.js'
import { CLAUDE_ALIASES, createModelLister, mapClaudeModels, mapCodexModels, parseOpencodeModels } from './harness-models.js'

const cell = (harness: string, extra: Partial<CWDoctorCell> = {}): CWDoctorCell => ({
  harness, status: 'connected', detail: null, config_env: 'CLAUDE_CONFIG_DIR', config_dir: `/tmp/acct/${harness}`,
  provider: 'native', provider_kind: 'native', model: null, unofficial: false, has_api_key: false, ...extra,
})

const doctor = (cells: CWDoctorCell[]): CWDoctor => ({
  schema: 1, cw_version: '0.3.0', cw_home: '/tmp/cw', generated: '',
  harnesses: [
    { name: 'claude', installed: true, path: '/bin/claude', version: '2', source: 'builtin' },
    { name: 'codex', installed: true, path: '/bin/codex', version: '1', source: 'builtin' },
    { name: 'opencode', installed: true, path: '/bin/opencode', version: '1', source: 'builtin' },
    { name: 'pi', installed: true, path: '/bin/pi', version: '1', source: 'builtin' },
  ],
  accounts: [{ name: 'work', root: '/tmp/acct', layout: 'split', default_harness: 'claude', harnesses: cells }],
  findings: [],
} as unknown as CWDoctor)

const keychain = () => JSON.stringify({ claudeAiOauth: { accessToken: 'oat-test', expiresAt: null } })
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })

describe('mapClaudeModels', () => {
  it('keeps the id and display name of each row', () => {
    expect(mapClaudeModels({ data: [{ id: 'claude-opus-5-5', display_name: 'Claude Opus 5.5' }, { id: 'bad id!' }, 'x'] }))
      .toEqual([{ id: 'claude-opus-5-5', label: 'Claude Opus 5.5', group: 'Versions' }])
  })
})

describe('mapCodexModels', () => {
  it('drops hidden models and marks the default', () => {
    const models = mapCodexModels({ data: [
      { id: 'gpt-6-luna', displayName: 'GPT-6-Luna', description: 'Fast', hidden: false, isDefault: true },
      { id: 'secret', displayName: 'Secret', hidden: true },
    ] })
    expect(models).toEqual([{ id: 'gpt-6-luna', label: 'GPT-6-Luna', description: 'Fast', isDefault: true }])
  })
})

describe('parseOpencodeModels', () => {
  it('reads one provider/model per line, grouped by provider', () => {
    expect(parseOpencodeModels('anthropic/claude-sonnet-5-5\n\nopenai/gpt-6\nnot a model\nopenai/gpt-6\n')).toEqual([
      { id: 'anthropic/claude-sonnet-5-5', label: 'anthropic/claude-sonnet-5-5', group: 'anthropic' },
      { id: 'openai/gpt-6', label: 'openai/gpt-6', group: 'openai' },
    ])
  })
})

describe('createModelLister', () => {
  it('lists Claude aliases then the account versions with its token', async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      expect((init?.headers as Record<string, string>).authorization).toBe('Bearer oat-test')
      return ok({ data: [{ id: 'claude-sonnet-5-5', display_name: 'Claude Sonnet 5.5' }] })
    })
    const lister = createModelLister({ fetchImpl: fetchImpl as unknown as typeof fetch, readKeychain: keychain })
    const list = await lister.list(doctor([cell('claude')]), 'work', 'claude')
    expect(list?.source).toBe('live')
    expect(list?.models.map(m => m.id)).toEqual([...CLAUDE_ALIASES.map(m => m.id), 'claude-sonnet-5-5'])
  })

  it('falls back to the aliases when Claude refuses, and caches for a short while', async () => {
    let now = 0
    const fetchImpl = vi.fn(async () => new Response('', { status: 401 }))
    const lister = createModelLister({ fetchImpl: fetchImpl as unknown as typeof fetch, readKeychain: keychain, now: () => now })
    const d = doctor([cell('claude')])
    const list = await lister.list(d, 'work', 'claude')
    expect(list).toMatchObject({ source: 'fallback', detail: 'Claude answered 401' })
    expect(list?.models).toEqual(CLAUDE_ALIASES)
    await lister.list(d, 'work', 'claude')
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    now = 61_000
    await lister.list(d, 'work', 'claude')
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('keeps the last good list when a later reading fails', async () => {
    let now = 0
    let fail = false
    const callAppServer = vi.fn(async () => {
      if (fail) throw new Error('codex app-server exited before answering')
      return { data: [{ id: 'gpt-6-luna', displayName: 'GPT-6-Luna' }] }
    })
    const lister = createModelLister({ callAppServer, now: () => now })
    const d = doctor([cell('codex')])
    expect((await lister.list(d, 'work', 'codex'))?.models.map(m => m.id)).toEqual(['gpt-6-luna'])
    fail = true
    now = 11 * 60_000
    const again = await lister.list(d, 'work', 'codex')
    expect(again).toMatchObject({ source: 'live', detail: 'codex app-server exited before answering' })
    expect(again?.models.map(m => m.id)).toEqual(['gpt-6-luna'])
  })

  it('runs opencode models with the account config folder', async () => {
    const runCommand = vi.fn(async (_bin: string, _args: string[], env: Record<string, string>) => {
      expect(env.OPENCODE_CONFIG_DIR).toBe('/tmp/acct/opencode')
      return 'openai/gpt-6\n'
    })
    const lister = createModelLister({ runCommand })
    const list = await lister.list(doctor([cell('opencode', { config_env: 'OPENCODE_CONFIG_DIR' })]), 'work', 'opencode')
    expect(runCommand).toHaveBeenCalledWith('/bin/opencode', ['models'], expect.any(Object))
    expect(list?.models.map(m => m.id)).toEqual(['openai/gpt-6'])
  })

  it('gives free text only for a harness that cannot list', async () => {
    const list = await createModelLister().list(doctor([cell('pi')]), 'work', 'pi')
    expect(list).toMatchObject({ source: 'fallback', models: [] })
  })

  it('answers null for an unknown account or harness', async () => {
    expect(await createModelLister().list(doctor([cell('claude')]), 'nobody', 'claude')).toBeNull()
    expect(await createModelLister().list(doctor([cell('claude')]), 'work', 'codex')).toBeNull()
  })
})
