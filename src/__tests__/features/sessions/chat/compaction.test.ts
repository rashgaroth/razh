import { expect, test } from 'bun:test'
import { CEILING, clock, compactProgress, expectedMs } from '@/features/sessions/chat/compaction'

test('the estimate rises smoothly and never reaches the end on its own', () => {
  const expected = expectedMs(150_000)
  const points = [0, 1_000, expected / 2, expected, expected * 3, expected * 50].map((t) => compactProgress(t, expected))
  for (let i = 1; i < points.length; i++) expect(points[i]!).toBeGreaterThan(points[i - 1]!)
  expect(points[0]).toBe(0)
  expect(points[3]!).toBeGreaterThan(0.8)
  expect(points[5]!).toBeLessThanOrEqual(CEILING)
})

test('bigger conversations are expected to take longer, within bounds', () => {
  expect(expectedMs(10_000)).toBe(15_000)
  expect(expectedMs(150_000)).toBeGreaterThan(expectedMs(50_000))
  expect(expectedMs(5_000_000)).toBe(120_000)
})

test('elapsed time reads short', () => {
  expect(clock(8_400)).toBe('8s')
  expect(clock(64_000)).toBe('1m 04s')
})
