import { guard } from '../app'
import { json, type Route } from './respond'
import { accountRoutes } from './routes/account'
import { agentRoutes } from './routes/agents'
import { fileRoutes } from './routes/files'
import { gitRoutes } from './routes/git'
import { itemRoutes } from './routes/items'
import { scheduleRoutes } from './routes/schedules'
import { sessionRoutes } from './routes/sessions'
import { todoRoutes } from './routes/todos'
import { toolRoutes } from './routes/tools'
import { usageRoutes } from './routes/usage'
import { whatsappRoutes } from './routes/whatsapp'
import { workRoutes } from './routes/work'
import { workspaceRoutes } from './routes/workspaces'

/** The REST API under `/api/`: the token bootstrap, then each route module in turn. */

const ROUTES: Route[] = [
  sessionRoutes,
  accountRoutes,
  usageRoutes,
  workRoutes,
  fileRoutes,
  gitRoutes,
  toolRoutes,
  scheduleRoutes,
  todoRoutes,
  // Items before workspaces: `/api/workspaces/:id/items` is theirs.
  itemRoutes,
  agentRoutes,
  workspaceRoutes,
  whatsappRoutes,
]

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
