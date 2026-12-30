// Where you are, as the part of the address after #

export type Route =
  | { v: 'home' }
  | { v: 'sessions' }
  | { v: 'project'; id: string }
  | { v: 'session'; id: string }
  // one of PAGES, or module:<id>
  | { v: 'page'; id: string }

const decode = (raw: string): string => { try { return decodeURIComponent(raw) } catch { return raw } }

export function parseRoute(hash: string): Route {
  const [at, ...rest] = hash.replace(/^#/, '').split('/')
  const id = decode(rest.join('/'))
  if (at === 'sessions') return { v: 'sessions' }
  if (at === 'p' && id) return { v: 'project', id }
  if (at === 's' && id.includes('::')) return { v: 'session', id }
  if (at === 'page' && id) return { v: 'page', id }
  return { v: 'home' }
}

export function hashOf(r: Route): string {
  if (r.v === 'home') return '#start'
  if (r.v === 'sessions') return '#sessions'
  return `#${r.v === 'project' ? 'p' : r.v === 'session' ? 's' : 'page'}/${encodeURIComponent(r.id)}`
}
