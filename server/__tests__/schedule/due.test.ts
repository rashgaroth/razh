import { expect, test } from 'bun:test'
import { dueAt, nextFire, nextFires, STALE_MS } from '../../schedule/due'

const at = (iso: string) => new Date(iso).getTime()
const daily = { cron: '0 7 * * *', enabled: true, createdAt: at('2026-12-01T12:00:00') }

test('nothing is due before the first occurrence', () => {
  expect(dueAt(daily, at('2026-12-02T06:59:00'))).toBeNull()
})

test('an occurrence fires once, on time', () => {
  expect(dueAt(daily, at('2026-12-02T07:00:20'))).toEqual({ at: at('2026-12-02T07:00:00'), late: false })
  expect(dueAt({ ...daily, lastFireAt: at('2026-12-02T07:00:00') }, at('2026-12-02T07:00:50'))).toBeNull()
})

test('after a gap only the latest missed occurrence runs, marked late', () => {
  const hourly = { ...daily, cron: '0 * * * *', lastFireAt: at('2026-12-02T07:00:00') }
  expect(dueAt(hourly, at('2026-12-02T10:30:00'))).toEqual({ at: at('2026-12-02T10:00:00'), late: true })
})

test('occurrences older than the stale window are dropped', () => {
  const now = at('2026-12-02T07:00:00') + STALE_MS + 60_000
  expect(dueAt(daily, now)).toBeNull()
})

test('paused schedules and bad expressions never fire', () => {
  expect(dueAt({ ...daily, enabled: false }, at('2026-12-02T07:00:10'))).toBeNull()
  expect(nextFire('not a cron', Date.now())).toBeNull()
  expect(dueAt({ ...daily, cron: 'nope' }, at('2026-12-02T07:00:10'))).toBeNull()
})

test('nextFires lists upcoming occurrences in order', () => {
  expect(nextFires('0 7 * * *', at('2026-12-02T08:00:00'))).toEqual([at('2026-12-03T07:00:00'), at('2026-12-04T07:00:00'), at('2026-12-05T07:00:00')])
})

test('cron reads in the Mac’s local time, not UTC', () => {
  // bun test runs in UTC; the server runs in the Mac's zone.
  const saved = process.env.TZ
  process.env.TZ = 'Asia/Jakarta'
  try {
    // 07:30 in Jakarta (00:30 UTC): the next 07:00 there is tomorrow, 00:00 UTC.
    expect(nextFire('0 7 * * *', Date.UTC(2026, 11, 2, 0, 30))).toBe(Date.UTC(2026, 11, 3, 0, 0))
    // 06:00 in Jakarta: today's 07:00 is still ahead.
    expect(nextFire('0 7 * * *', Date.UTC(2026, 11, 1, 23, 0))).toBe(Date.UTC(2026, 11, 2, 0, 0))
  } finally {
    process.env.TZ = saved
  }
})
