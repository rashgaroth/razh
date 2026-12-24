import { freshUsage, usage, work } from '../../app'
import { workReport, type FocusEntry } from '../../usage/work'
import { body, json, type Route } from '../respond'
import { isProvider, reportFilter, UUID } from '../validate'

/** The person's own work for Analytics: the report, and the focus time the browser reports. */

const MAX_ENTRIES = 20
/** A browser reports once a minute; a little more covers a late timer. */
const MAX_SECONDS = 120

const isFocusEntry = (e: unknown): e is FocusEntry => {
  if (typeof e !== 'object' || e === null) return false
  const { sessionId, provider, seconds } = e as Record<string, unknown>
  return (
    (sessionId === null || (typeof sessionId === 'string' && UUID.test(sessionId))) &&
    (provider === undefined || isProvider(provider)) &&
    Number.isInteger(seconds) &&
    (seconds as number) >= 1 &&
    (seconds as number) <= MAX_SECONDS
  )
}

export const workRoutes: Route = async (req, url) => {
  if (url.pathname === '/api/work' && req.method === 'GET') {
    const filter = reportFilter(url)
    if ('error' in filter) return json(filter, 400)
    await freshUsage()
    return json(workReport(usage.db, filter))
  }

  if (url.pathname === '/api/work/focus' && req.method === 'POST') {
    const entries = (await body<{ entries?: unknown }>(req))?.entries
    if (!Array.isArray(entries) || entries.length > MAX_ENTRIES || !entries.every(isFocusEntry)) return json({ error: 'Invalid focus time.' }, 400)
    work.recordFocus(entries)
    return json({ ok: true })
  }

  return undefined
}
