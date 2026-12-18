import type { PermissionMode } from '@anthropic-ai/claude-agent-sdk'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Effort } from '../claude/runner'
import { APP_DIR } from '../core/guard'

/** Schedules and their run history, kept in one JSON file and written whole on each change. */

/** What became of one firing: still going, waiting on an approval, finished, failed, or skipped because the last one was still going. */
export type RunState = 'running' | 'waiting' | 'done' | 'error' | 'skipped'

/** One firing of a schedule; `sessionId` is the session it started (none when skipped). */
export type Run = {
  sessionId?: string
  firedAt: number
  status: RunState
  /** Fired after its time, catching up on an occurrence missed while RAZH was not running. */
  late?: boolean
  endedAt?: number
  costUsd?: number
  /** The start of the run's first reply, or why it failed. */
  summary?: string
}

/** A prompt Claude runs in a folder on a cron schedule, each time in a new session. */
export type Schedule = {
  id: string
  name: string
  prompt: string
  /** Five-field cron in the Mac's local time zone. */
  cron: string
  cwd: string
  model?: string
  effort?: Effort
  permissionMode: PermissionMode
  enabled: boolean
  createdAt: number
  /** The chat a schedule was made from, when Claude made it. */
  createdFrom?: string
  /** The occurrence it last fired for; the next one is computed from here. */
  lastFireAt?: number
  /** Newest first. */
  runs: Run[]
}

/** What a caller may set on a schedule; the rest is the store's. */
export type ScheduleInput = Pick<Schedule, 'name' | 'prompt' | 'cron' | 'cwd' | 'model' | 'effort' | 'permissionMode' | 'enabled' | 'createdFrom'>

/** Runs kept per schedule; older ones drop off. */
export const MAX_RUNS = 50

function load(file: string): Schedule[] {
  try {
    const v = JSON.parse(readFileSync(file, 'utf8'))
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

/** The schedule list on disk; `onChange` hears every write. */
export function createScheduleStore(file = join(APP_DIR, 'schedules.json'), onChange: () => void = () => {}) {
  const schedules = load(file)
  const save = () => {
    try {
      writeFileSync(file, JSON.stringify(schedules, null, 2), { mode: 0o600 })
    } catch (err) {
      console.error('Could not save schedules:', err)
    }
    onChange()
  }
  const get = (id: string) => schedules.find((s) => s.id === id)
  const need = (id: string) => {
    const s = get(id)
    if (!s) throw new Error('No schedule with this id.')
    return s
  }

  return {
    list: () => schedules,
    get,
    create(input: ScheduleInput) {
      const s: Schedule = { ...input, id: crypto.randomUUID(), createdAt: Date.now(), runs: [] }
      schedules.push(s)
      save()
      return s
    },
    update(id: string, patch: Partial<ScheduleInput>) {
      const s = need(id)
      const turnedOn = patch.enabled && !s.enabled
      Object.assign(s, patch)
      // A schedule turned back on starts from now, rather than catching up on what it skipped while paused.
      if (turnedOn || patch.cron) s.lastFireAt = Date.now()
      save()
      return s
    },
    remove(id: string) {
      const i = schedules.findIndex((s) => s.id === id)
      if (i < 0) return false
      schedules.splice(i, 1)
      save()
      return true
    },
    /** Records a run; `at` is the occurrence it fired for, absent for a manual run, which leaves the schedule's place alone. */
    fired(id: string, at: number | undefined, run: Run) {
      const s = need(id)
      if (at !== undefined) s.lastFireAt = at
      s.runs.unshift(run)
      s.runs.length = Math.min(s.runs.length, MAX_RUNS)
      save()
    },
    /** Updates the run that `sessionId` belongs to; returns its schedule, or undefined when no schedule started it. */
    patchRun(sessionId: string, patch: Partial<Run>) {
      for (const s of schedules) {
        const run = s.runs.find((r) => r.sessionId === sessionId)
        if (!run) continue
        Object.assign(run, patch)
        save()
        return s
      }
    },
    /** Sessions the runs on record started. A run that drops off its schedule (the newest MAX_RUNS stay, or the schedule is removed) is a plain session again. */
    runSessions: () => new Set(schedules.flatMap((s) => s.runs.flatMap((r) => (r.sessionId ? [r.sessionId] : [])))),
    /** The run a session belongs to, if a schedule started it. */
    runOf(sessionId: string) {
      for (const s of schedules) {
        const run = s.runs.find((r) => r.sessionId === sessionId)
        if (run) return { schedule: s, run }
      }
    },
  }
}

/** The store as the scheduler, routes and tools use it. */
export type ScheduleStore = ReturnType<typeof createScheduleStore>
