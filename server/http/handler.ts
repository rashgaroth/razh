import type { Server } from 'bun'
import { guard } from '../app'
import { api } from './api'
import { json } from './respond'
import { serveStatic } from './static'

/** Entry for every request: `/ws` upgrades, `/api/` to the API, the rest to the built app. Errors become a JSON 500. */
export async function handle(req: Request, server: Server<undefined>): Promise<Response | undefined> {
  const url = new URL(req.url)
  try {
    if (url.pathname === '/ws') {
      const denied = guard.check(req, { needsToken: true })
      if (denied) return denied
      return server.upgrade(req) ? undefined : new Response('Upgrade failed', { status: 400 })
    }
    return url.pathname.startsWith('/api/') ? await api(req, url) : await serveStatic(req, url)
  } catch (err) {
    console.error(err)
    return json({ error: err instanceof Error ? err.message : 'Internal error' }, 500)
  }
}
