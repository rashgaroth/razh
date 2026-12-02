import { expect, test } from 'bun:test'
import { tone, until } from '@/lib/meter'

test('tone moves from ok to mid to high at the thresholds', () => {
  expect([0, 49.9, 50, 79, 80, 100].map(tone)).toEqual(['ok', 'ok', 'mid', 'mid', 'high', 'high'])
})

test('until reads minutes, hours and days', () => {
  const now = 1_000_000_000_000
  expect(until(now + 12 * 60_000, now)).toBe('12m')
  expect(until(now + (2 * 60 + 5) * 60_000, now)).toBe('2h 05m')
  expect(until(now + (4 * 24 + 10) * 3_600_000, now)).toBe('4d 10h')
  expect(until(now - 5000, now)).toBe('0m')
})
