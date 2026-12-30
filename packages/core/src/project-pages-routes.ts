import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { MAX_IMAGE_BYTES, MAX_PAGE_BYTES, checkProjectPage, type ProjectImageUpload, type ProjectPageConflict, type ProjectPages } from './project-pages.js'

// /api/cw/project-pages/:project, for registered CW projects only
export function projectPagesRoutes(pages: ProjectPages, known: (project: string) => boolean): Hono {
  const app = new Hono()

  app.onError((err, c) => {
    console.error(`[project-pages] ${err.message}`)
    return c.json({ error: 'The project page could not be read or saved' }, 500)
  })

  app.use('/:project/*', async (c, next) => {
    if (!known(c.req.param('project'))) return c.json({ error: 'Unknown project' }, 404)
    return next()
  })

  app.get('/:project', (c) => c.json(pages.get(c.req.param('project'))))

  app.put('/:project', bodyLimit({ maxSize: MAX_PAGE_BYTES, onError: (c) => c.json({ error: 'The page takes up to 2 MB' }, 400) }), async (c) => {
    const checked = checkProjectPage(await c.req.json<unknown>().catch(() => null))
    if (!checked.ok) return c.json({ error: checked.error }, 400)
    const saved = pages.save(c.req.param('project'), checked.value)
    if (saved.ok) return c.json(saved.page)
    return c.json({ error: 'This page was changed somewhere else', page: saved.current } satisfies ProjectPageConflict, 409)
  })

  // the body is the image itself
  app.post('/:project/images', bodyLimit({ maxSize: MAX_IMAGE_BYTES, onError: (c) => c.json({ error: 'An image takes up to 10 MB' }, 413) }), async (c) => {
    const added = pages.addImage(c.req.param('project'), new Uint8Array(await c.req.arrayBuffer()))
    return added.ok ? c.json({ id: added.id } satisfies ProjectImageUpload) : c.json({ error: added.error }, 400)
  })

  app.get('/:project/images/:id', (c) => {
    const image = pages.image(c.req.param('project'), c.req.param('id'))
    if (!image) return c.json({ error: 'Unknown image' }, 404)
    return c.body(image.bytes, 200, {
      'Content-Type': image.type,
      'X-Content-Type-Options': 'nosniff',
      // an id never names other bytes
      'Cache-Control': 'private, max-age=31536000, immutable',
    })
  })

  app.delete('/:project/images/:id', (c) =>
    pages.removeImage(c.req.param('project'), c.req.param('id')) ? c.json({ ok: true }) : c.json({ error: 'Unknown image' }, 404))

  return app
}
