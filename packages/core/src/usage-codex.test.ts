import { afterEach, describe, expect, it } from 'vitest'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { callCodexAppServer } from './usage-codex.js'

describe('callCodexAppServer', () => {
  const originalPath = process.env.PATH
  let dir = ''
  afterEach(() => {
    process.env.PATH = originalPath
    if (dir) rmSync(dir, { recursive: true, force: true })
  })

  // Orky.app completes PATH with the login shell's after this module is imported,
  // and codex is `#!/usr/bin/env node`: the app server must see the PATH of the call
  it('spawns the app server with the PATH current at the call, not at import', async () => {
    dir = mkdtempSync(join(tmpdir(), 'codex-path-'))
    const tools = join(dir, 'tools')
    mkdirSync(tools)
    const marker = join(tools, 'codex-helper')
    writeFileSync(marker, '#!/bin/sh\necho \'{"id":2,"result":{"data":[{"id":"gpt-astra"}]}}\'\n')
    chmodSync(marker, 0o755)
    const bin = join(dir, 'codex')
    // like `#!/usr/bin/env node`: it runs only when PATH finds its helper
    writeFileSync(bin, '#!/bin/sh\nread line\nexec codex-helper\n')
    chmodSync(bin, 0o755)

    process.env.PATH = `${tools}:${originalPath}`
    const result = await callCodexAppServer(bin, dir, 5000, 'model/list')
    expect(result).toEqual({ data: [{ id: 'gpt-astra' }] })
  })
})
