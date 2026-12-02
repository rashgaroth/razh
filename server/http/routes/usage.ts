import { freshUsage, usage } from '../../app'
import { sessionUsage, usageReport } from '../../usage/report'
import { json, type Route } from '../respond'
import { isProvider } from '../validate'

/** Token and cost analytics: the report over a range, and one session's usage. */
export const usageRoutes: Route = async (req, url) => {
  if (req.method !== 'GET') return undefined

  if (url.pathname === '/api/usage') {
    const range = url.searchParams.get('days')
    const days = range === 'all' || range === null ? null : Number(range)
    if (days !== null && (!Number.isInteger(days) || days < 1 || days > 3650)) return json({ error: 'Invalid range.' }, 400)
    const provider = url.searchParams.get('provider') ?? undefined
    if (provider !== undefined && !isProvider(provider)) return json({ error: 'Unknown provider.' }, 400)
    await freshUsage()
    return json(usageReport(usage.db, days, provider))
  }

  const perSession = url.pathname.match(/^\/api\/usage\/sessions\/([0-9a-f-]{36})$/)
  if (perSession) {
    await freshUsage()
    return json(sessionUsage(usage.db, perSession[1]))
  }

  return undefined
}
