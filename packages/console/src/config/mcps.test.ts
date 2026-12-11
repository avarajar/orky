import { describe, expect, it } from 'vitest'
import { disabledFor, isDefaultMcp, mcpChipState, needsRestart, toggleMcp, type LoadedMcp } from './mcps.js'

const m = (name: string, prefix: string): LoadedMcp => ({ name, prefix, title: '' })
const mcps = [m('linear', 'mcp__linear'), m('github', 'mcp__plugin_github_github'), m('Slack', 'mcp__claude_ai_Slack'), m('Notion', 'mcp__claude_ai_Notion'), m('playwright', 'mcp__playwright'), m('Gmail', 'mcp__claude_ai_Gmail')]
const defaults = ['Linear', 'GitHub', 'slack', 'notion']

describe('MCP defaults', () => {
  it('matches names whatever their case or punctuation', () => {
    expect(isDefaultMcp(m('GitHub', ''), defaults)).toBe(true)
    expect(isDefaultMcp(m('linear-server', ''), defaults)).toBe(true)
    expect(isDefaultMcp(m('playwright', ''), defaults)).toBe(false)
  })
  it('turns off everything outside the defaults', () => {
    expect(disabledFor(mcps, 'defaults', defaults)).toEqual(['mcp__playwright', 'mcp__claude_ai_Gmail'])
  })
  it('loads everything without a saved list, or when asked for all', () => {
    expect(disabledFor(mcps, 'defaults', null)).toEqual([])
    expect(disabledFor(mcps, 'all', defaults)).toEqual([])
  })
  it('turns every MCP off for none', () => {
    expect(disabledFor(mcps, 'none', defaults)).toHaveLength(6)
  })
})

describe('session MCP switches', () => {
  it('turns one MCP off or back on, leaving the rest', () => {
    expect(toggleMcp(['mcp__linear'], 'mcp__claude_ai_Gmail')).toEqual(['mcp__linear', 'mcp__claude_ai_Gmail'])
    expect(toggleMcp(['mcp__linear', 'mcp__claude_ai_Gmail'], 'mcp__claude_ai_Gmail')).toEqual(['mcp__linear'])
  })
  it('says a chip waits for a restart only while the live terminal runs another choice', () => {
    expect(mcpChipState('mcp__claude_ai_Gmail', [], ['mcp__claude_ai_Gmail'])).toEqual({ on: true, pending: 'on' })
    expect(mcpChipState('mcp__linear', ['mcp__linear'], [])).toEqual({ on: false, pending: 'off' })
    expect(mcpChipState('mcp__linear', ['mcp__linear'], ['mcp__linear'])).toEqual({ on: false, pending: null })
    expect(mcpChipState('mcp__linear', ['mcp__linear'], null)).toEqual({ on: false, pending: null })
  })
  it('needs a restart when the saved list and the running one differ, in any order', () => {
    expect(needsRestart(['a', 'b'], ['b', 'a'])).toBe(false)
    expect(needsRestart(['a'], ['a', 'b'])).toBe(true)
    expect(needsRestart(['a'], null)).toBe(false)
  })
})
