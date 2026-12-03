import type { Schedule } from './store'

/** When a schedule should fire, computed from its cron and the occurrence it last fired for. */

/** An occurrence missed by more than this (RAZH was not running, the Mac slept) is dropped instead of run late. */
export const STALE_MS = 6 * 60 * 60_000

/** Past this, an occurrence that does fire is marked late. */
const LATE_MS = 2 * 60_000

/** The Mac's UTC offset at `t`, in ms (positive east of UTC). */
const offset = (t: number) => -new Date(t).getTimezoneOffset() * 60_000

/**
 * The first occurrence of `cron` after `from` in the Mac's local time, or null
 * when the expression is invalid or never fires. `Bun.cron.parse` reads cron
 * in UTC (Bun 1.3 ignores its `tz` option), so the clock is shifted to local
 * wall time for the parse and back after it.
 * ponytail: a time inside a DST jump resolves to the shifted hour; fine for daily jobs.
 */
export function nextFire(cron: string, from: number): number | null {
  try {
    const wall = Bun.cron.parse(cron, from + offset(from))?.getTime()
    return wall === undefined ? null : wall - offset(wall - offset(wall))
  } catch {
    return null
  }
}

/** The next `count` occurrences after `from`. */
export function nextFires(cron: string, from: number, count = 3) {
  const out: number[] = []
  let at: number | null = from
  while (out.length < count && (at = nextFire(cron, at)) !== null) out.push(at)
  return out
}

/** Whether `cron` is a valid expression that fires at least once more. */
export const isCron = (cron: string) => cron.length <= 100 && nextFire(cron, Date.now()) !== null

/**
 * The occurrence a schedule should fire for now: the latest one that has come
 * due since it last fired. Occurrences older than `STALE_MS` are never run, so
 * the search starts no earlier than that.
 * ponytail: one catch-up run per schedule, no backfill of every missed occurrence.
 */
export function dueAt(s: Pick<Schedule, 'cron' | 'enabled' | 'lastFireAt' | 'createdAt'>, now: number): { at: number; late: boolean } | null {
  if (!s.enabled) return null
  let at = nextFire(s.cron, Math.max(s.lastFireAt ?? s.createdAt, now - STALE_MS))
  if (at === null || at > now) return null
  // Several may have passed (a sleep, a restart): only the latest one runs.
  for (let next = nextFire(s.cron, at); next !== null && next <= now; next = nextFire(s.cron, at)) at = next
  return { at, late: now - at > LATE_MS }
}
