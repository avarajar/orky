import { describe, it, expect } from 'vitest'
import { compareVersions, parseTracker, parseTrackerPage, targetDate, upcoming, type LinearRelease } from './releases'

const HIGHLIGHT = '1.6.3 (**target** - 1/5/26) --- 1.6.2 (**target** - 12/22/26) --- ✅ 1.6.1 (**target** - 12/9/26) --- ✅ 1.6.0 (**target** 11/27/26) --- Release 1.6.0 (**target** 11/27/26) --- ✅ Sync Off-cycle release (sync feature) (**target** - 11/3/26) --- ✅ 1.5.4 (internal **target** - 9/9/26 — Sep 7 is Labor Day - customer --- Two...'

const rel = (version: string, stageType = 'planned'): LinearRelease => ({ id: version, name: version, version, slugId: `s${version}`, stageType })

describe('parseTracker', () => {
  it('reads versions, targets and shipped marks, once per version', () => {
    expect(parseTracker(HIGHLIGHT)).toEqual([
      { version: '1.6.3', target: '1/5/26', shipped: false },
      { version: '1.6.2', target: '12/22/26', shipped: false },
      { version: '1.6.1', target: '12/9/26', shipped: true },
      { version: '1.6.0', target: '11/27/26', shipped: true },
      { version: '1.5.4', target: '9/9/26', shipped: true },
    ])
  })

  it('takes nothing from an empty highlight', () => {
    expect(parseTracker(null)).toEqual([])
    expect(parseTracker('no releases here')).toEqual([])
  })
})

describe('upcoming', () => {
  it('skips stale open releases below the last shipped one', () => {
    const list = upcoming([rel('1.6.2'), rel('1.5.9'), rel('1.5.2', 'started'), rel('1.4.0', 'canceled')], parseTracker(HIGHLIGHT))
    expect(list.map(u => [u.version, u.target, u.due, u.linear?.slugId])).toEqual([['1.6.2', '12/22/26', '2026-12-22', 's1.6.2'], ['1.6.3', '1/5/26', '2027-01-05', undefined]])
  })

  it('counts a release Linear released as shipped', () => {
    expect(upcoming([rel('1.2.0', 'released'), rel('1.4.0'), rel('1.3.0'), rel('1.1.0')], []).map(u => u.version)).toEqual(['1.3.0', '1.4.0'])
  })

  it('without anything shipped keeps only the newest open release', () => {
    expect(upcoming([rel('1.5.2', 'started'), rel('1.6.2'), rel('1.5.9')], []).map(u => u.version)).toEqual(['1.6.2'])
  })

  it('merges a version spelled differently in Linear and the tracker', () => {
    const list = upcoming([{ ...rel('v1.7'), version: 'v1.7' }], parseTracker('1.7.0 (target - 2/1/27) --- ✅ 1.6.3 (target - 1/5/27)'))
    expect(list.map(u => [u.version, u.target, Boolean(u.linear)])).toEqual([['1.7.0', '2/1/27', true]])
  })

  it('keeps an earlier target that is only weeks before the previous one', () => {
    const list = upcoming([], parseTracker('1.6.4 (target - 12/20/26) --- 1.6.3 (target - 12/28/26) --- ✅ 1.6.2'))
    expect(list.map(u => u.due)).toEqual(['2026-12-28', '2026-12-20'])
  })

  it('orders versions by number, not text', () => {
    expect(compareVersions('1.10.0', '1.9.0')).toBeGreaterThan(0)
  })
})

describe('targetDate', () => {
  it('reads M/D/YY as a local day', () => {
    expect(targetDate('12/22/26')?.toDateString()).toBe(new Date(2026, 11, 22).toDateString())
    expect(targetDate('13/40/26')).toBeNull()
    expect(targetDate(undefined)).toBeNull()
  })
})

describe('parseTrackerPage', () => {
  const PAGE = [
    'Intro <link-preview source="https://linear.app/acme/issue/ZZ-1" />',
    '<b><span color="gray">1.6.3 (target  - 1/5/26)</span></b>',
    '<td>nothing yet</td>',
    '<b><span color="gray">1.6.2 (target  - 12/22/26)</span></b>',
    '<link-preview url="https://app.notion.com/p/x#1" source="https://linear.app/acme/issue/MOB-1" /><br /><link-preview source="https://linear.app/acme/issue/mob-2/some-title" />',
    '(moved from 1.6.1) <link-preview source="https://linear.app/acme/issue/MER-3/title" />',
    '<b>✅ 1.6.1 (target  - 12/9/26)</b>',
    '<link-preview source="https://linear.app/acme/issue/MOB-1" />',
    '<b><span color="gray">✅ </span></b><b>1.6.0 (target 11/27/26)</b>',
    '<b>Release 1.6.0 (target 11/27/26)</b>',
    'https://linear.app/acme/issue/OLD-9',
  ].join('\n')

  it('reads each release header and the Linear issues under it, up to the next header', () => {
    const page = parseTrackerPage(PAGE)
    expect(page.entries).toEqual([
      { version: '1.6.3', target: '1/5/26', shipped: false },
      { version: '1.6.2', target: '12/22/26', shipped: false },
      { version: '1.6.1', target: '12/9/26', shipped: true },
      { version: '1.6.0', target: '11/27/26', shipped: true },
    ])
    expect(page.sections).toEqual({ '1.6.3': [], '1.6.2': ['MOB-1', 'MOB-2', 'MER-3'], '1.6.1': ['MOB-1'], '1.6.0': ['OLD-9'] })
  })

  it('takes no header from a line that only mentions a version', () => {
    expect(parseTrackerPage('Oberon code cleanup (moved from 1.6.0a)\n1.4.5 (2.0.6)').entries).toEqual([])
  })
})
