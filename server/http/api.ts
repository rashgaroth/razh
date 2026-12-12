import { guard } from '../app'
import { json, type Route } from './respond'
import { accountRoutes } from './routes/account'
import { fileRoutes } from './routes/files'
import { gitRoutes } from './routes/git'
import { scheduleRoutes } from './routes/schedules'
import { sessionRoutes } from './routes/sessions'
import { todoRoutes } from './routes/todos'
import { toolRoutes } from './routes/tools'
import { usageRoutes } from './routes/usage'

/** The REST API under `/api/`: the token bootstrap, then each route module in turn. */

const ROUTES: Route[] = [sessionRoutes, accountRoutes, usageRoutes, fileRoutes, gitRoutes, toolRoutes, scheduleRoutes, todoRoutes]

export async function api(req: Request, url: URL): Promise<Response> {
  if (req.method === 'GET' && url.pathname === '/api/session') {
    // Same-origin bootstrap call from the dev server; issues the token cookie.
    if (!guard.mayIssueToken(req)) return new Response('Forbidden', { status: 403 })
    return new Response(null, { status: 204, headers: { 'set-cookie': guard.tokenCookie } })
  }

  const denied = guard.check(req, { needsToken: true })
  if (denied) return denied

  for (const route of ROUTES) {
    const res = await route(req, url)
    if (res) return res
  }
  return json({ error: 'Not found' }, 404)
}
