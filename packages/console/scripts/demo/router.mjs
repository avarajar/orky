// A few lines of routing over node:http, so the demo needs nothing installed.

export class Answer {
  constructor(status, body, type = 'application/json; charset=utf-8', headers = {}) { Object.assign(this, { status, body, type, headers }) }
}
export const refuse = (status, error, more = {}) => new Answer(status, { error, ...more })

export class Router {
  routes = []

  on(method, path, run) {
    const names = []
    const pattern = new RegExp(`^${path.replace(/:(\w+)/g, (_, name) => { names.push(name); return '([^/]+)' })}$`)
    this.routes.push({ method, pattern, names, run })
    return this
  }

  get(path, run) { return this.on('GET', path, run) }
  post(path, run) { return this.on('POST', path, run) }
  put(path, run) { return this.on('PUT', path, run) }
  delete(path, run) { return this.on('DELETE', path, run) }

  // null when no route has this path
  async handle(req, url) {
    let known = false
    for (const { method, pattern, names, run } of this.routes) {
      const match = pattern.exec(url.pathname)
      if (!match) continue
      known = true
      if (method !== req.method) continue
      const params = Object.fromEntries(names.map((name, i) => [name, decodeURIComponent(match[i + 1])]))
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      const raw = Buffer.concat(chunks)
      let body = {}
      try { body = JSON.parse(raw.toString('utf8')) ?? {} } catch { /* not JSON, or empty */ }
      const out = await run({ params, query: url.searchParams, body, raw })
      return out instanceof Answer ? out : new Answer(200, out)
    }
    return known ? refuse(405, 'Method not allowed') : null
  }
}
