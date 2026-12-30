import { describe, expect, it } from 'vitest'
import type { ProjectDecision, ProjectMaterial, ProjectPageInput } from '@forge-dev/core'
import { isLink, materialFrom, mergedLine, mergePages, mergeText, samePage } from './projectPage.js'

const page = (over: Partial<ProjectPageInput> = {}): ProjectPageInput => ({ goal: '', brief: '', decisions: [], material: [], ...over })
const decision = (id: string, text = id): ProjectDecision => ({ id, text, at: 1, from: '' })
const note = (id: string, title = id): ProjectMaterial => ({ id, kind: 'note', title, note: '', from: 'You' })
const ids = () => { let n = 0; return () => `new${++n}` }
const merge = (base: ProjectPageInput, mine: ProjectPageInput, theirs: ProjectPageInput) => mergePages(base, mine, theirs, ids())

describe('samePage', () => {
  it('takes a missing name and an empty one as the same, whatever the order of fields', () => {
    expect(samePage(page({ title: '', leftOut: '' }), page())).toBe(true)
    expect(samePage(page({ decisions: [{ from: '', at: 1, text: 'a', id: 'a' }] }), page({ decisions: [decision('a')] }))).toBe(true)
    expect(samePage(page({ material: [note('a'), note('b')] }), page({ material: [note('b'), note('a')] }))).toBe(false)
  })
})

describe('mergeText', () => {
  it('takes the side that changed', () => {
    expect(mergeText('a', 'a', 'b')).toEqual({ text: 'b', both: false })
    expect(mergeText('a', 'b', 'a')).toEqual({ text: 'b', both: false })
  })
  it('joins changes in different paragraphs', () => {
    expect(mergeText('one\ntwo\nthree', 'ONE\ntwo\nthree', 'one\ntwo\nTHREE')).toEqual({ text: 'ONE\ntwo\nTHREE', both: false })
    expect(mergeText('one\ntwo', 'one\ntwo\nmine', 'zero\none\ntwo')).toEqual({ text: 'zero\none\ntwo\nmine', both: false })
  })
  it('keeps both where they disagree, and leaves the rest once', () => {
    expect(mergeText('top\nold\nend', 'top\nmine\nend', 'top\ntheirs\nend')).toEqual({ text: 'top\ntheirs\nmine\nend', both: true })
    expect(mergeText('', 'mine', 'theirs')).toEqual({ text: 'theirs\nmine', both: true })
    expect(mergeText('a\nb', 'a\nb\nmine', 'a\nb\ntheirs')).toEqual({ text: 'a\nb\ntheirs\nmine', both: true })
  })
  it('does not repeat text one side already holds', () => {
    expect(mergeText('', 'hello there', 'hello')).toEqual({ text: 'hello there', both: false })
  })
  it('keeps a rewrite over a removal', () => {
    expect(mergeText('a\nb\nc', 'a\nc', 'a\nB!\nc')).toEqual({ text: 'a\nB!\nc', both: false })
    expect(mergeText('a\nb\nc', 'a\nB!\nc', 'a\nc')).toEqual({ text: 'a\nB!\nc', both: false })
  })
})

describe('mergePages', () => {
  it('joins what each side added', () => {
    const base = page({ decisions: [decision('a')], material: [note('n')] })
    const out = merge(base, { ...base, goal: 'Faster search', decisions: [decision('m'), decision('a')] }, { ...base, brief: 'About', decisions: [decision('t'), decision('a')] })
    expect(out.both).toEqual([])
    expect(out.page).toMatchObject({ goal: 'Faster search', brief: 'About' })
    expect(out.page.decisions.map(d => d.id)).toEqual(['m', 't', 'a'])
  })
  it('keeps a removal from either side', () => {
    const base = page({ material: [note('a'), note('b'), note('c')] })
    const out = merge(base, page({ material: [note('b'), note('c')] }), page({ material: [note('a'), note('b')] }))
    expect(out.page.material.map(m => m.id)).toEqual(['b'])
  })
  it('keeps what was rewritten on one side and removed on the other', () => {
    const base = page({ material: [note('a'), note('b')] })
    const out = merge(base, page({ material: [note('b', 'mine')] }), page({ material: [note('a', 'theirs')] }))
    expect(out.page.material.map(m => m.title).sort()).toEqual(['mine', 'theirs'])
  })
  it('keeps both versions of an item rewritten twice', () => {
    const base = page({ material: [note('a')] })
    const out = merge(base, page({ material: [note('a', 'mine')] }), page({ material: [note('a', 'theirs')] }))
    expect(out.page.material).toEqual([note('a', 'theirs'), note('new1', 'mine')])
    expect(out.both).toEqual(['material'])
  })
  it('keeps the other goal and name as notes', () => {
    const out = merge(page({ goal: 'old' }), page({ goal: 'mine', title: 'Acorn' }), page({ goal: 'theirs', title: 'Oak' }))
    expect(out.page).toMatchObject({ goal: 'mine', title: 'Acorn' })
    expect(out.page.material.map(m => m.kind === 'note' && m.note)).toEqual(['Oak', 'theirs'])
    expect(out.both).toEqual(['name', 'goal'])
  })
  it('settles: merging the merged page again changes nothing', () => {
    const theirs = page({ goal: 'theirs', brief: 'x', decisions: [decision('t')] })
    const once = merge(page(), page({ goal: 'mine', brief: 'y', decisions: [decision('m')] }), theirs).page
    expect(samePage(merge(theirs, once, theirs).page, once)).toBe(true)
    expect(samePage(merge(page(), once, once).page, once)).toBe(true)
  })
  it('says what it kept twice', () => {
    expect(mergedLine([])).toMatch(/both changes/)
    expect(mergedLine(['goal', 'brief', 'material'])).toMatch(/goal, brief and material$/)
  })
})

describe('materialFrom', () => {
  it('reads links by where they go', () => {
    expect(materialFrom('https://www.notion.so/team/Launch-plan-0123456789abcdef0123456789abcdef', ids())).toMatchObject({ kind: 'notion', title: 'Launch plan', from: 'notion.so' })
    expect(materialFrom('figma.com/file/ab/Home-screen?node=1', ids())).toMatchObject({ kind: 'figma', title: 'Home screen', url: 'https://figma.com/file/ab/Home-screen?node=1' })
    expect(materialFrom('https://notnotion.so.example.com', ids())).toMatchObject({ kind: 'link', title: 'notnotion.so.example.com' })
  })
  it('makes a note of anything else', () => {
    expect(materialFrom('Colours\nBlue first', ids())).toEqual({ id: 'new1', kind: 'note', title: 'Colours', note: 'Blue first', from: 'You' })
    expect(materialFrom(' \n ')).toBeNull()
    expect(isLink('two words.com')).toBe(false)
    expect(materialFrom(`https://example.com/${'a'.repeat(2100)}`, ids())?.kind).toBe('note')
  })
})
