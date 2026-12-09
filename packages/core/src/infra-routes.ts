import { Hono } from 'hono'
import { DockerApiError } from './docker-api.js'
import { Infra, InfraError } from './docker-infra.js'
import { SessionEnvError, type SessionEnvs } from './session-envs.js'

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,254}$/
const MAX_TARGETS = 2000

function list(value: unknown): string[] | null {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > MAX_TARGETS || !value.every(v => typeof v === 'string' && ID_RE.test(v))) return null
  return value as string[]
}

// The Docker runtime's stacks, unused images, loose volumes and build cache, and the actions on them
export function infraRoutes(infra: Infra, envs?: SessionEnvs): Hono {
  const app = new Hono()

  app.onError((err, c) => {
    if (err instanceof InfraError) return c.json({ error: err.message }, err.status)
    if (err instanceof SessionEnvError) return c.json({ error: err.message }, err.status)
    if (err instanceof DockerApiError) return c.json({ error: err.message }, 502)
    throw err
  })

  app.get('/status', async (c) => c.json(await infra.status(c.req.query('fresh') === '1')))

  app.post('/use-context', (c) => c.json(infra.useContext()))

  app.get('/settings', (c) => c.json(infra.settings()))
  app.put('/settings', async (c) => c.json(infra.saveSettings(await c.req.json().catch(() => null))))

  app.post('/stop', async (c) => {
    const body = await c.req.json<{ containers?: unknown }>().catch(() => ({} as { containers?: unknown }))
    const containers = list(body.containers)
    if (!containers?.length) return c.json({ error: 'containers must be a list of container ids' }, 400)
    return c.json({ results: await infra.stop(containers) })
  })

  app.post('/remove', async (c) => {
    const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>))
    if (body.confirm !== true) return c.json({ error: 'removing needs confirm: true' }, 400)
    const containers = list(body.containers)
    const volumes = list(body.volumes)
    const images = list(body.images)
    if (!containers || !volumes || !images) return c.json({ error: 'containers, volumes and images must be lists of ids or names' }, 400)
    if (!containers.length && !volumes.length && !images.length) return c.json({ error: 'nothing to remove' }, 400)
    return c.json(await infra.remove({ containers, volumes, images }))
  })

  app.post('/prune-build-cache', async (c) => {
    const body = await c.req.json<{ confirm?: unknown }>().catch(() => ({} as { confirm?: unknown }))
    if (body.confirm !== true) return c.json({ error: 'pruning needs confirm: true' }, 400)
    return c.json(await infra.pruneBuildCache())
  })

  if (envs) {
    const PROJECT_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/
    const SESSION_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,200}$/
    const project = (p: string) => { if (!PROJECT_RE.test(p)) throw new SessionEnvError('not a project name'); return p }
    const session = (p: string) => { if (!SESSION_RE.test(p)) throw new SessionEnvError('not a session folder'); return p }

    // every project's setup, its template and the session environments with their database sizes
    app.get('/envs', async (c) => {
      const configs = envs.configs()
      const sessions = envs.sessions().map(({ vars, ...rest }) => ({ ...rest, vars: Object.keys(vars) }))
      const projects = await Promise.all(Object.keys(configs).map(async (p) => ({
        project: p,
        config: configs[p],
        template: await envs.templateInfo(p).catch(() => null),
        sizes: await envs.sizes(p).catch(() => ({})),
      })))
      return c.json({ projects, sessions, overview: await envs.overview().catch(() => []) })
    })
    app.post('/envs/:project/turn-on', async (c) => c.json(await envs.turnOn(project(c.req.param('project')))))
    app.post('/envs/:project/start-postgres', async (c) => c.json(await envs.startPostgres(project(c.req.param('project')))))
    app.post('/envs/:project/detect', async (c) => c.json(await envs.detect(project(c.req.param('project')))))
    app.put('/envs/:project', async (c) => c.json(envs.saveConfig(project(c.req.param('project')), await c.req.json().catch(() => null))))
    app.post('/envs/:project/template', async (c) => c.json(await envs.createTemplate(project(c.req.param('project')))))
    app.post('/envs/:project/sessions/:sessionDir', async (c) => {
      const made = await envs.provision(project(c.req.param('project')), session(c.req.param('sessionDir')))
      if (!made) return c.json({ error: 'Session environments are off for this project' }, 409)
      return c.json({ ...made, vars: Object.keys(made.vars) })
    })
    app.delete('/envs/:project/sessions/:sessionDir', async (c) => {
      const body = await c.req.json<{ confirm?: unknown }>().catch(() => ({} as { confirm?: unknown }))
      if (body.confirm !== true) return c.json({ error: 'removing needs confirm: true' }, 400)
      return c.json(await envs.teardown(project(c.req.param('project')), session(c.req.param('sessionDir'))) ?? { dropped: [] })
    })
  }

  return app
}
