import type { Database } from 'bun:sqlite'

const DAY = 86_400_000

const TOKENS = `
  sum(input) AS input, sum(output) AS output, sum(cache_write_5m + cache_write_1h) AS cacheWrite,
  sum(cache_read) AS cacheRead, coalesce(sum(cost), 0) AS cost, sum(cost IS NULL) AS unpriced, count(*) AS responses`

type Totals = { input: number; output: number; cacheWrite: number; cacheRead: number; cost: number; unpriced: number; responses: number }

/** Start of the local day `days - 1` days ago, so "7 days" means today plus the six before it. */
export function since(days: number | null) {
  if (days === null) return 0
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d.getTime() - (days - 1) * DAY
}

/** What a report covers: a range in days (null for all time), and optionally one provider and one project folder. */
export type ReportFilter = { days: number | null; provider?: 'claude' | 'codex'; project?: string }

export function usageReport(db: Database, { days, provider, project }: ReportFilter) {
  const from = since(days)
  // `provider` is validated against a fixed list by the caller, so it is safe to inline.
  const only = `${provider ? ` AND provider = '${provider}'` : ''}${project ? ' AND session_id IN (SELECT session_id FROM session_root WHERE root = $project)' : ''}`
  const p = { $from: from, ...(project ? { $project: project } : {}) }
  const totals = db.query<Totals & { sessions: number }, [typeof p]>(`SELECT ${TOKENS}, count(DISTINCT session_id) AS sessions FROM usage WHERE ts >= $from${only}`).get(p)!

  const daily = db
    .query<{ day: string; model: string; cost: number; output: number }, [typeof p]>(
      `SELECT date(ts / 1000, 'unixepoch', 'localtime') AS day, model, coalesce(sum(cost), 0) AS cost, sum(output) AS output
       FROM usage WHERE ts >= $from${only} GROUP BY day, model ORDER BY day`,
    )
    .all(p)

  const byModel = db
    .query<Totals & { model: string }, [typeof p]>(`SELECT model, max(provider) AS provider, ${TOKENS} FROM usage WHERE ts >= $from${only} GROUP BY model ORDER BY cost DESC`)
    .all(p)

  const byProject = db
    .query<Totals & { cwd: string | null; sessions: number }, [typeof p]>(
      `SELECT r.root AS cwd, ${TOKENS}, count(DISTINCT u.session_id) AS sessions
       FROM usage u JOIN session_root r USING (session_id) WHERE u.ts >= $from${only} GROUP BY r.root ORDER BY cost DESC LIMIT 12`,
    )
    .all(p)

  const topSessions = db
    .query<Totals & { sessionId: string; cwd: string | null; first: number; last: number }, [typeof p]>(
      `SELECT u.session_id AS sessionId, max(u.provider) AS provider, r.root AS cwd, ${TOKENS}, min(u.ts) AS first, max(u.ts) AS last
       FROM usage u JOIN session_root r USING (session_id) WHERE u.ts >= $from${only} GROUP BY u.session_id ORDER BY cost DESC LIMIT 25`,
    )
    .all(p)

  return { from, totals, daily, byModel, byProject, topSessions }
}

export function sessionUsage(db: Database, sessionId: string) {
  const totals = db.query<Totals, [string]>(`SELECT ${TOKENS} FROM usage WHERE session_id = ?`).get(sessionId)!
  const byModel = db
    .query<Totals & { model: string }, [string]>(`SELECT model, ${TOKENS} FROM usage WHERE session_id = ? GROUP BY model ORDER BY cost DESC`)
    .all(sessionId)
  return { totals, byModel }
}
