import { describe, it, expect } from 'vitest'
import { countdown, isWaiting, sortByState, summary, toneOf } from './labels'
import type { Issue } from './reader'

const issue = (id: string, statusType: string): Issue => ({ id, title: id, status: statusType, statusType })

describe('labels', () => {
  it('groups issues in progress first and closed last', () => {
    const sorted = sortByState([issue('A', 'completed'), issue('B', 'started'), issue('C', 'backlog'), issue('D', 'started'), issue('E', 'weird')])
    expect(sorted.map(i => i.id)).toEqual(['B', 'D', 'C', 'A', 'E'])
  })

  it('sums up what is done and going', () => {
    expect(summary([issue('A', 'completed'), issue('B', 'started'), issue('C', 'unstarted')])).toBe('3 issues yours · 1 done · 1 in progress')
    expect(summary([])).toBe('Nothing assigned to you')
    expect(summary([{ ...issue('A', 'started'), status: 'Ready for QA' }, issue('B', 'started')])).toBe('2 issues yours · 0 done · 1 in progress · 1 in review or QA')
  })

  it('tells a started issue waiting on QA or review from one in progress', () => {
    expect(toneOf({ status: 'In Progress', statusType: 'started' })).toBe('--blue')
    expect(toneOf({ status: 'Ready for QA [UAT]', statusType: 'started' })).toBe('--purple')
    expect(toneOf({ status: 'Done', statusType: 'completed' })).toBe('--green')
    expect(isWaiting({ status: 'Needs tests', statusType: 'started' })).toBe(false)
  })

  it('counts days to a target ahead only', () => {
    const now = new Date(2026, 11, 11, 15)
    expect(countdown(new Date(2026, 11, 22), now)).toBe('in 11 days')
    expect(countdown(new Date(2026, 11, 12), now)).toBe('tomorrow')
    expect(countdown(new Date(2026, 11, 11), now)).toBe('today')
    expect(countdown(new Date(2026, 0, 5), now)).toBeNull()
  })
})
