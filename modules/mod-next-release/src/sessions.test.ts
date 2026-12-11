import { describe, it, expect } from 'vitest'
import type { SessionInfo } from '@forge-dev/sdk'
import { notionUrl, sectionUrl, sessionFor } from './sessions'

const s = (sessionDir: string, status = 'active', extra: Partial<SessionInfo> = {}): SessionInfo => ({ project: 'app', sessionDir, type: 'task', status, ...extra })

describe('sessionFor', () => {
  it('finds the start card session, whatever the case', () => {
    expect(sessionFor('MOB-1', 'app', [s('task-MOB-1')])).toEqual({ sessionDir: 'task-MOB-1', done: false })
    expect(sessionFor('MOB-1', 'app', [s('task-mob-1')])).toEqual({ sessionDir: 'task-mob-1', done: false })
  })

  it('prefers an active session over a done one, and the plain name over a titled one', () => {
    expect(sessionFor('MOB-1', 'app', [s('task-MOB-1', 'done'), s('task-mob-1-fix-it')])?.sessionDir).toBe('task-mob-1-fix-it')
    expect(sessionFor('MOB-1', 'app', [s('task-mob-1-fix-it'), s('task-MOB-1')])?.sessionDir).toBe('task-MOB-1')
    expect(sessionFor('MOB-1', 'app', [s('task-MOB-1', 'done')])).toEqual({ sessionDir: 'task-MOB-1', done: true })
  })

  it('skips other projects, reviews and issues whose id only starts the same', () => {
    expect(sessionFor('MOB-1', 'app', [s('task-MOB-1', 'active', { project: 'web' }), s('task-MOB-10'), s('review-pr-MOB-1', 'active', { type: 'review' })])).toBeUndefined()
  })
})

describe('sectionUrl', () => {
  it('points the tracker at a release header', () => {
    expect(sectionUrl('https://www.notion.so/abc#old', '1.6.2', true)).toBe('https://www.notion.so/abc#:~:text=1.6.2%20(target')
    expect(sectionUrl('https://www.notion.so/abc', '1.7.0-rc1', false)).toBe('https://www.notion.so/abc#:~:text=1.7.0%2Drc1')
  })
})

describe('notionUrl', () => {
  it('keeps a link and turns an id into one', () => {
    expect(notionUrl('https://www.notion.so/abc')).toBe('https://www.notion.so/abc')
    expect(notionUrl('32ee7381-7d5e-8064-83ff-e24294627ae7')).toBe('https://www.notion.so/32ee73817d5e806483ffe24294627ae7')
    expect(notionUrl('')).toBeNull()
    expect(notionUrl('not an id')).toBeNull()
  })
})
