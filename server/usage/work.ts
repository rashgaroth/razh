import type { Database } from 'bun:sqlite'
import { countWords } from './prompts'
import { since, type ReportFilter } from './report'

/**
 * The person's own work: prompts sent and time spent watching RAZH, per day
 * and per project. Prompts typed in RAZH and focus time are recorded here as
 * they happen; prompts from the phone and the terminal come from the
 * transcript index (`prompts.ts`). A project is a session's first folder
 * (`session_root`), the same one spend is grouped by.
 */

type Provider = 'claude' | 'codex'

/** Seconds RAZH was watched with one session open (null: another page). */
export type FocusEntry = { sessionId: string | null; provider?: Provider; seconds: number }

/** Records prompts sent from RAZH and focus time reported by the browser. */
export function createWork(db: Database) {
  const addPrompt = db.query("INSERT INTO prompts (id, session_id, provider, source, ts, words) VALUES (?, ?, ?, 'razh', ?, ?)")
  const addFocus = db.query('INSERT INTO focus (ts, session_id, provider, seconds) VALUES (?, ?, ?, ?)')

  return {
    recordPrompt(sessionId: string, provider: Provider, text: string) {
      addPrompt.run(`razh:${crypto.randomUUID()}`, sessionId, provider, Date.now(), countWords(text))
    },
    recordFocus: db.transaction((entries: FocusEntry[]) => {
      const now = Date.now()
      for (const e of entries) addFocus.run(now, e.sessionId, e.provider ?? null, e.seconds)
    }),
  }
}

type Totals = { focus: number; prompts: number; words: number; razh: number; phone: number; terminal: number; desktop: number }
type Daily = { day: string; focus: number; prompts: number; words: number; razh: number }
type ByProject = { cwd: string | null; focus: number; prompts: number; words: number }

const DAY = "date(ts / 1000, 'unixepoch', 'localtime')"

export function workReport(db: Database, { days, provider, project }: ReportFilter) {
  const from = since(days)
  const p = { $from: from, ...(provider ? { $provider: provider } : {}), ...(project ? { $project: project } : {}) }
  // A row joined to its session's project; rows with no session (another page) only show without a project filter.
  const rows = (table: 'prompts' | 'focus') =>
    `SELECT t.*, r.root AS cwd FROM ${table} t LEFT JOIN session_root r USING (session_id)
     WHERE t.ts >= $from${provider ? ' AND t.provider = $provider' : ''}${project ? ' AND r.root = $project' : ''}`

  const promptsByDay = db
    .query<{ day: string; prompts: number; words: number; razh: number }, [typeof p]>(
      `SELECT ${DAY} AS day, count(*) AS prompts, sum(words) AS words, sum(source = 'razh') AS razh FROM (${rows('prompts')}) GROUP BY day`,
    )
    .all(p)
  const focusByDay = db.query<{ day: string; focus: number }, [typeof p]>(`SELECT ${DAY} AS day, sum(seconds) AS focus FROM (${rows('focus')}) GROUP BY day`).all(p)

  const byDay = new Map<string, Daily>()
  const dayOf = (day: string) => byDay.get(day) ?? byDay.set(day, { day, focus: 0, prompts: 0, words: 0, razh: 0 }).get(day)!
  for (const d of promptsByDay) Object.assign(dayOf(d.day), { prompts: d.prompts, words: d.words, razh: d.razh })
  for (const d of focusByDay) dayOf(d.day).focus = d.focus
  const daily = [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day))

  const bySource = db
    .query<{ source: string; prompts: number; words: number }, [typeof p]>(`SELECT source, count(*) AS prompts, sum(words) AS words FROM (${rows('prompts')}) GROUP BY source`)
    .all(p)
  const totals: Totals = { focus: 0, prompts: 0, words: 0, razh: 0, phone: 0, terminal: 0, desktop: 0 }
  for (const s of bySource) {
    totals.prompts += s.prompts
    totals.words += s.words
    if (s.source in totals) totals[s.source as keyof Totals] = s.prompts
  }
  totals.focus = focusByDay.reduce((n, d) => n + d.focus, 0)

  const byProject = db
    .query<ByProject, [typeof p]>(
      `SELECT cwd, sum(focus) AS focus, sum(prompts) AS prompts, sum(words) AS words FROM (
         SELECT cwd, seconds AS focus, 0 AS prompts, 0 AS words FROM (${rows('focus')})
         UNION ALL SELECT cwd, 0, 1, words FROM (${rows('prompts')})
       ) GROUP BY cwd ORDER BY focus DESC, prompts DESC LIMIT 12`,
    )
    .all(p)

  // Every project a session has started in, the most recently started first, for the project filter.
  const projects = db
    .query<{ root: string }, []>('SELECT root FROM session_root WHERE root IS NOT NULL GROUP BY root ORDER BY max(first_ts) DESC')
    .all()
    .map((r) => r.root)

  // RAZH prompts and focus time exist only from the day they were first recorded.
  const firstTracked = db.query<{ ts: number | null }, []>("SELECT min(ts) AS ts FROM (SELECT min(ts) AS ts FROM focus UNION ALL SELECT min(ts) FROM prompts WHERE source = 'razh')").get()?.ts ?? null

  return { from, firstTracked, totals, daily, byProject, projects }
}
