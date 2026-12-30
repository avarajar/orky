import { describe, expect, it } from 'vitest'
import { hashOf, parseRoute, type Route } from './routes.js'

describe('routes', () => {
  it('reads back every route it writes, slashes and spaces included', () => {
    const all: Route[] = [
      { v: 'home' }, { v: 'sessions' }, { v: 'project', id: 'No project' }, { v: 'session', id: 'acorn::task-task/form header' },
      { v: 'page', id: 'infra' }, { v: 'page', id: 'module:mod-today' },
    ]
    for (const r of all) expect(parseRoute(hashOf(r))).toEqual(r)
  })
  it('opens Home for anything else', () => {
    for (const hash of ['', '#', '#s/acorn', '#p/', '#nothing', '#page']) expect(parseRoute(hash)).toEqual({ v: 'home' })
  })
  it('keeps a broken escape as it is', () => {
    expect(parseRoute('#p/100%')).toEqual({ v: 'project', id: '100%' })
  })
})
