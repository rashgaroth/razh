import { todos } from '../../app'
import { body, json, type Route } from '../respond'
import { UUID } from '../validate'

/** A chat's to-do note: read it, tick items, remove one, or clear the ticked ones (`?all` clears every item). */
export const todoRoutes: Route = async (req, url) => {
  const m = url.pathname.match(/^\/api\/todos\/([^/]+)(?:\/([^/]+))?$/)
  if (!m) return undefined
  const [, sessionId, id] = m as unknown as [string, string, string | undefined]
  if (!UUID.test(sessionId) || (id !== undefined && !UUID.test(id))) return json({ error: 'Invalid request.' }, 400)
  const { method } = req

  if (method === 'GET' && !id) return json(todos.list(sessionId))
  if (method === 'DELETE' && !id) return json({ removed: url.searchParams.has('all') ? todos.clear(sessionId) : todos.clearDone(sessionId) })
  if (method === 'PATCH' && id) {
    const done = (await body<{ done?: unknown }>(req))?.done
    if (typeof done !== 'boolean') return json({ error: 'Invalid body.' }, 400)
    const t = todos.setDone(sessionId, id, done)
    return t ? json(t) : json({ error: 'No to-do with this id.' }, 404)
  }
  if (method === 'DELETE' && id) return todos.remove(sessionId, id) ? json({ ok: true }) : json({ error: 'No to-do with this id.' }, 404)
  return undefined
}
