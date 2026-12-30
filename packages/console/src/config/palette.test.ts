import { describe, expect, it } from 'vitest'
import { findEntries, type PaletteEntry } from './palette.js'

const entry = (id: string, scope: PaletteEntry['scope'], hint = '', later = false): PaletteEntry => ({ id, scope, icon: 'home', label: id, hint, later, run: () => {} })
const all = [entry('Fix sign in', 'sessions', 'Dev, acorn'), entry('Old review', 'sessions', 'Review, acorn', true), entry('acorn', 'projects'), entry('Infra', 'pages', 'page', true)]
const ids = (query: string, scope: PaletteEntry['scope'] = 'all') => findEntries(all, query, scope).map(e => e.id)

describe('findEntries', () => {
  it('keeps quiet entries out until you type or pick their scope', () => {
    expect(ids('')).toEqual(['Fix sign in', 'acorn'])
    expect(ids('', 'sessions')).toEqual(['Fix sign in', 'Old review'])
    expect(ids('infra')).toEqual(['Infra'])
  })
  it('matches every word, in the label or its hint', () => {
    expect(ids('acorn dev')).toEqual(['Fix sign in'])
    expect(ids('ACORN')).toEqual(['Fix sign in', 'Old review', 'acorn'])
    expect(ids('acorn nothing')).toEqual([])
  })
})
