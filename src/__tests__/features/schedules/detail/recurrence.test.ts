import { expect, test } from 'bun:test'
import { describeCron, parseCron, switchKind, toCron } from '@/features/schedules/detail/recurrence'

test('presets round-trip through cron', () => {
  for (const cron of ['15 * * * *', '0 7 * * *', '30 9 * * 1-5', '0 8 * * 1,3,5']) expect(toCron(parseCron(cron))).toBe(cron)
})

test('anything else stays custom, untouched', () => {
  for (const cron of ['*/5 * * * *', '0 7 1 * *', '0 9-17 * * *', 'nonsense']) expect(parseCron(cron)).toEqual({ kind: 'custom', cron })
})

test('weekly days are deduplicated, with 7 read as Sunday', () => {
  expect(parseCron('0 7 * * 7,0,3')).toEqual({ kind: 'weekly', days: [0, 3], hour: 7, minute: 0 })
})

test('switching presets keeps the time', () => {
  expect(switchKind({ kind: 'daily', hour: 7, minute: 30 }, 'weekly')).toEqual({ kind: 'weekly', days: [1], hour: 7, minute: 30 })
  expect(switchKind({ kind: 'weekdays', hour: 6, minute: 5 }, 'custom')).toEqual({ kind: 'custom', cron: '5 6 * * 1-5' })
})

test('schedules read in words', () => {
  expect(describeCron('0 7 * * *')).toBe('Every day at 07:00')
  expect(describeCron('30 9 * * 1-5')).toBe('Weekdays at 09:30')
  expect(describeCron('0 8 * * 0,1')).toBe('Mon, Sun at 08:00')
  expect(describeCron('0 * * * *')).toBe('Every hour')
  expect(describeCron('*/5 * * * *')).toBe('Custom schedule')
})
