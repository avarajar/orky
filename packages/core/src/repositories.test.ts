import { describe, expect, it } from 'vitest'
import { Repositories, repositoryUrl } from './repositories.js'
import type { CWProject } from './cw-types.js'
import type { Runner } from './task-review.js'

const project = (path: string): CWProject => ({ path, account: 'home', type: 'fullstack', registered: '2026-01-01T00:00:00Z' })

describe('repositoryUrl', () => {
  it.each([
    ['git@github.com:acme/lantern.git', 'https://github.com/acme/lantern'],
    ['git@github.com-work:acme/lantern.git', 'https://github.com/acme/lantern'],
    ['github.com:acme/lantern', 'https://github.com/acme/lantern'],
    ['ssh://git@github.com:22/acme/lantern.git', 'https://github.com/acme/lantern'],
    ['ssh://git@ssh.github.com:443/acme/lantern.git', 'https://github.com/acme/lantern'],
    ['https://github.com/acme/lantern.git/', 'https://github.com/acme/lantern'],
    ['https://someone:s3cret@git.example.com:8443/team/sub/lantern.git?token=abc#x', 'https://git.example.com:8443/team/sub/lantern'],
    ['http://token@git.example.com/team/lantern', 'https://git.example.com/team/lantern'],
    ['user:s3cret@git.example.com:team/lantern.git?token=abc', 'https://git.example.com/team/lantern'],
    ['git@github.com.evil.example:acme/lantern.git', 'https://github.com.evil.example/acme/lantern'],
  ])('%s', (remote, url) => expect(repositoryUrl(`${remote}\n`)).toBe(url))

  it.each(['/srv/git/lantern.git', '../lantern', './a:b', '~/lantern', 'file:///srv/lantern.git', 'C:\\code\\lantern', 'work:acme/lantern', 'https://github.com', 'https://', ''])('leaves out %j', (remote) => {
    expect(repositoryUrl(remote)).toBeNull()
  })
})

describe('Repositories', () => {
  it('reads each origin with an args array, a few at a time, and keeps it five minutes', async () => {
    let now = 0
    let active = 0
    let most = 0
    const calls: Array<[string, string[], string]> = []
    const run: Runner = async (bin, args, cwd) => {
      calls.push([bin, args, cwd])
      most = Math.max(most, ++active)
      await new Promise(r => setTimeout(r, 5))
      active--
      if (cwd === '/p/none') return { code: 2, stdout: '', stderr: "error: No such remote 'origin'" }
      return { code: 0, stdout: cwd === '/p/local' ? '/srv/git/x.git\n' : `git@github.com:acme/${cwd.slice(3)}.git\n`, stderr: '' }
    }
    const names = ['none', 'local', ...Array.from({ length: 10 }, (_, i) => `app${i}`)]
    const projects = Object.fromEntries(names.map(n => [n, project(`/p/${n}`)]))
    const repos = new Repositories({ run, projects: () => projects, now: () => now })

    const first = await repos.list()
    expect(Object.keys(first)).toHaveLength(10)
    expect(first.app3).toEqual({ url: 'https://github.com/acme/app3' })
    expect(calls[0]).toEqual(['git', ['remote', 'get-url', 'origin'], '/p/none'])
    expect(most).toBe(4)

    await repos.list()
    expect(calls).toHaveLength(12)
    projects.later = project('/p/later')
    expect((await repos.list()).later).toEqual({ url: 'https://github.com/acme/later' })
    expect(calls).toHaveLength(13)
    await repos.list(true)
    expect(calls).toHaveLength(26)
    now = 5 * 60_000
    await repos.list()
    expect(calls).toHaveLength(39)
  })

  it('leaves out a project whose reading throws', async () => {
    const repos = new Repositories({ run: () => Promise.reject(new Error('gone')), projects: () => ({ lantern: project('/p/lantern') }) })
    expect(await repos.list()).toEqual({})
  })
})
