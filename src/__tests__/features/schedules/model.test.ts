import { expect, test } from 'bun:test'
import { unreadRun, wantsLook, type Run, type Schedule } from '@/features/schedules/model'

const seen = { base: 1000, seen: { read: 5000, opened: 2000 } }
const run = (r: Partial<Run>): Run => ({ sessionId: 'new', firedAt: 1500, status: 'done', endedAt: 3000, ...r })

test('a run is unread once it ends after its chat was last open, or after tracking began', () => {
  expect(unreadRun(run({}), seen)).toBe(true)
  expect(unreadRun(run({ status: 'error' }), seen)).toBe(true)
  expect(unreadRun(run({ sessionId: 'read' }), seen)).toBe(false)
  // Opened before it ended: the result came after.
  expect(unreadRun(run({ sessionId: 'opened' }), seen)).toBe(true)
  // Ended before RAZH tracked reads.
  expect(unreadRun(run({ endedAt: 900 }), seen)).toBe(false)
  // Still going, skipped, or without a session: nothing to read yet.
  expect(unreadRun(run({ status: 'running', endedAt: undefined }), seen)).toBe(false)
  expect(unreadRun(run({ status: 'skipped', sessionId: undefined }), seen)).toBe(false)
})

test('a schedule wants a look for an unread result or a run waiting on an approval', () => {
  const schedule = (runs: Run[]) => ({ runs }) as Schedule
  expect(wantsLook(schedule([run({ sessionId: 'read' })]), seen)).toBe(false)
  expect(wantsLook(schedule([run({ sessionId: 'read' }), run({})]), seen)).toBe(true)
  expect(wantsLook(schedule([run({ sessionId: 'read', status: 'waiting', endedAt: undefined })]), seen)).toBe(true)
})
