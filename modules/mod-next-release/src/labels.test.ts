import { describe, it, expect } from 'vitest'
import { byLane, countdown, isWaiting, sortByState, toneOf, verdict } from './labels'
import type { Issue } from './reader'

const issue = (id: string, statusType: string): Issue => ({ id, title: id, status: statusType, statusType })

describe('labels', () => {
  it('groups issues in progress first and closed last', () => {
    const sorted = sortByState([issue('A', 'completed'), issue('B', 'started'), issue('C', 'backlog'), issue('D', 'started'), issue('E', 'weird')])
    expect(sorted.map(i => i.id)).toEqual(['B', 'D', 'C', 'A', 'E'])
  })

  it('splits issues by who they wait on', () => {
    const lanes = byLane([issue('A', 'completed'), { ...issue('B', 'started'), status: 'Ready for QA' }, issue('C', 'started'), issue('D', 'backlog')])
    expect(Object.fromEntries(Object.entries(lanes).map(([k, l]) => [k, l.map(i => i.id)]))).toEqual({ yours: ['C', 'D'], waiting: ['B'], done: ['A'] })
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

describe('verdict', () => {
  it('says whether the release, the label and Notion agree, and where the issue is when they do not', () => {
    expect(verdict({ release: true, label: true, tracker: true })).toEqual({ text: 'In all three', ok: true })
    expect(verdict({ release: false, label: false, tracker: true })).toEqual({ text: 'Only in Notion', ok: false })
    expect(verdict({ release: false, label: true, tracker: true })).toEqual({ text: 'Not in the Linear release', ok: false })
    expect(verdict({ release: true, label: false, tracker: false })).toEqual({ text: 'Only in the Linear release', ok: false })
    expect(verdict({ release: true, label: false, tracker: true })).toEqual({ text: 'Not in the label', ok: false })
    expect(verdict({ release: true, label: true })).toEqual({ text: 'In the Linear release and the label', ok: true })
    expect(verdict({})).toBeNull()
  })
})
