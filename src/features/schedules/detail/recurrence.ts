/**
 * The recurrence editor's presets and their cron. Anything the presets cannot
 * say stays a custom cron expression, edited as text.
 */

export type Recurrence =
  | { kind: 'hourly'; minute: number }
  | { kind: 'daily'; hour: number; minute: number }
  | { kind: 'weekdays'; hour: number; minute: number }
  | { kind: 'weekly'; days: number[]; hour: number; minute: number }
  | { kind: 'custom'; cron: string }

export type RecurrenceKind = Recurrence['kind']

/** Monday first, as the week reads here; values are cron weekdays (0 is Sunday). */
export const WEEK = [
  { day: 1, short: 'Mon' },
  { day: 2, short: 'Tue' },
  { day: 3, short: 'Wed' },
  { day: 4, short: 'Thu' },
  { day: 5, short: 'Fri' },
  { day: 6, short: 'Sat' },
  { day: 0, short: 'Sun' },
]

const NUM = /^\d{1,2}$/
const inRange = (v: string, max: number) => NUM.test(v) && Number(v) <= max

/** Reads a cron as a preset when it is one, else as custom. */
export function parseCron(cron: string): Recurrence {
  const f = cron.trim().split(/\s+/)
  if (f.length !== 5) return { kind: 'custom', cron }
  const [m, h, dom, mon, dow] = f as [string, string, string, string, string]
  if (!inRange(m, 59) || dom !== '*' || mon !== '*') return { kind: 'custom', cron }
  const minute = Number(m)
  if (h === '*' && dow === '*') return { kind: 'hourly', minute }
  if (!inRange(h, 23)) return { kind: 'custom', cron }
  const hour = Number(h)
  if (dow === '*') return { kind: 'daily', hour, minute }
  if (dow === '1-5') return { kind: 'weekdays', hour, minute }
  const days = dow.split(',')
  if (days.every((d) => /^[0-7]$/.test(d))) return { kind: 'weekly', days: [...new Set(days.map((d) => Number(d) % 7))].sort(), hour, minute }
  return { kind: 'custom', cron }
}

export function toCron(r: Recurrence): string {
  switch (r.kind) {
    case 'hourly':
      return `${r.minute} * * * *`
    case 'daily':
      return `${r.minute} ${r.hour} * * *`
    case 'weekdays':
      return `${r.minute} ${r.hour} * * 1-5`
    case 'weekly':
      return `${r.minute} ${r.hour} * * ${(r.days.length ? r.days : [1]).join(',')}`
    case 'custom':
      return r.cron
  }
}

/** Switching presets keeps the time already picked. */
export function switchKind(r: Recurrence, kind: RecurrenceKind): Recurrence {
  const minute = 'minute' in r ? r.minute : 0
  const hour = 'hour' in r ? r.hour : 9
  const days = r.kind === 'weekly' ? r.days : [1]
  switch (kind) {
    case 'hourly':
      return { kind, minute }
    case 'daily':
    case 'weekdays':
      return { kind, hour, minute }
    case 'weekly':
      return { kind, days, hour, minute }
    case 'custom':
      return { kind, cron: toCron(r) }
  }
}

export const clock = (hour: number, minute: number) => `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`

/** The schedule in words: "Every day at 07:00". */
export function describeCron(cron: string): string {
  const r = parseCron(cron)
  switch (r.kind) {
    case 'hourly':
      return r.minute === 0 ? 'Every hour' : `Every hour at :${String(r.minute).padStart(2, '0')}`
    case 'daily':
      return `Every day at ${clock(r.hour, r.minute)}`
    case 'weekdays':
      return `Weekdays at ${clock(r.hour, r.minute)}`
    case 'weekly':
      return `${WEEK.filter((d) => r.days.includes(d.day)).map((d) => d.short).join(', ')} at ${clock(r.hour, r.minute)}`
    case 'custom':
      return cron === '* * * * *' ? 'Every minute' : 'Custom schedule'
  }
}
