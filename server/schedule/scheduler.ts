import { existsSync } from 'node:fs'
import type { ServerEvent, SendOptions } from '../claude/runner'
import { dueAt } from './due'
import type { Schedule, ScheduleStore } from './store'

/**
 * Fires schedules and follows the runs they start. One tick every 30 s checks
 * every schedule against the clock, so a restart, a missed occurrence and a
 * sleeping Mac all take the same path; no timer has to survive any of them.
 */

const TICK_MS = 30_000
/** Characters of a run's first reply kept as its summary. */
const SUMMARY_CHARS = 280

type Deps = {
  store: ScheduleStore
  /** Starts the session (the runner's `send`). */
  send: (sessionId: string, text: string, opts: SendOptions) => Promise<void>
  /** Whether a session still has a live run here. */
  isLive: (sessionId: string) => boolean
  notify: (title: string, body: string) => void
  now?: () => number
  folderExists?: (path: string) => boolean
}

const summarize = (text: string) => {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > SUMMARY_CHARS ? `${flat.slice(0, SUMMARY_CHARS - 1)}…` : flat
}

export function createScheduler({ store, send, isLive, notify, now = Date.now, folderExists = existsSync }: Deps) {
  // Runs that were going when RAZH last stopped cannot finish now.
  for (const s of store.list())
    for (const r of s.runs)
      if ((r.status === 'running' || r.status === 'waiting') && r.sessionId)
        store.patchRun(r.sessionId, { status: 'error', endedAt: now(), summary: 'RAZH stopped before this run finished.' })

  function end(s: Schedule, sessionId: string, ok: boolean, summary: string) {
    store.patchRun(sessionId, { status: ok ? 'done' : 'error', endedAt: now(), summary })
    notify(s.name, ok ? summary || 'Finished.' : `Failed: ${summary}`)
  }

  /** Starts a run of `s`. `at` is the occurrence it fires for; a manual run leaves the schedule's place alone. */
  async function fire(s: Schedule, at?: number, late = false) {
    const last = s.runs[0]
    if (last?.sessionId && (last.status === 'running' || last.status === 'waiting')) {
      if (isLive(last.sessionId)) {
        store.fired(s.id, at, { firedAt: now(), status: 'skipped', summary: 'The last run was still going.' })
        return
      }
      store.patchRun(last.sessionId, { status: 'error', endedAt: now(), summary: 'Ended without a reply.' })
    }
    const sessionId = crypto.randomUUID()
    store.fired(s.id, at, { sessionId, firedAt: now(), status: 'running', late: late || undefined })
    if (!folderExists(s.cwd)) {
      end(s, sessionId, false, `The folder ${s.cwd} is not there anymore.`)
      return sessionId
    }
    try {
      await send(sessionId, s.prompt, {
        newSession: { cwd: s.cwd, model: s.model, effort: s.effort, permissionMode: s.permissionMode },
        scheduled: true,
      })
    } catch (err) {
      end(s, sessionId, false, err instanceof Error ? err.message : String(err))
    }
    return sessionId
  }

  function tick() {
    for (const s of store.list()) {
      const due = dueAt(s, now())
      if (due) void fire(s, due.at, due.late)
    }
  }

  return {
    /** Starts ticking, firing anything already due at once; returns a stop function. */
    start() {
      tick()
      const timer = setInterval(tick, TICK_MS)
      return () => clearInterval(timer)
    },
    tick,
    /** Fires a schedule now, outside its schedule; resolves to the new run's session id. */
    runNow(id: string) {
      const s = store.get(id)
      if (!s) throw new Error('No schedule with this id.')
      return fire(s)
    },
    /** Follows the runs this scheduler started; every runner event passes through here. */
    observe(sessionId: string, event: ServerEvent) {
      const found = store.runOf(sessionId)
      if (!found) return
      const { schedule, run } = found
      // Only the first turn is the run; later turns are the user talking about it.
      if (run.status !== 'running' && run.status !== 'waiting') return
      if (event.type === 'turn-end') return end(schedule, sessionId, !event.isError, summarize(event.result ?? ''))
      if (event.type !== 'status') return
      if (event.status === 'error') return end(schedule, sessionId, false, event.error ?? 'The run stopped.')
      if (event.status === 'waiting' && run.status === 'running') {
        store.patchRun(sessionId, { status: 'waiting' })
        notify(schedule.name, 'Needs your approval.')
      }
      if (event.status === 'running' && run.status === 'waiting') store.patchRun(sessionId, { status: 'running' })
    },
  }
}

/** The scheduler as the routes and tools use it. */
export type Scheduler = ReturnType<typeof createScheduler>
