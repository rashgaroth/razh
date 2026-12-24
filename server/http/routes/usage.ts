import { freshUsage, usage } from '../../app'
import { sessionUsage, usageReport } from '../../usage/report'
import { json, type Route } from '../respond'
import { reportFilter } from '../validate'

/** Token and cost analytics: the report over a range, and one session's usage. */
export const usageRoutes: Route = async (req, url) => {
  if (req.method !== 'GET') return undefined

  if (url.pathname === '/api/usage') {
    const filter = reportFilter(url)
    if ('error' in filter) return json(filter, 400)
    await freshUsage()
    return json(usageReport(usage.db, filter))
  }

  const perSession = url.pathname.match(/^\/api\/usage\/sessions\/([0-9a-f-]{36})$/)
  if (perSession) {
    await freshUsage()
    return json(sessionUsage(usage.db, perSession[1]))
  }

  return undefined
}
