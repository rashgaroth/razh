import { expect, test } from 'bun:test'
import { isUnread } from '@/features/sessions/list/unread'

test('older than the base is read, newer activity is unread until seen, 0 is unread by hand', () => {
  const state = { base: 100, seen: { a: 200, b: 0 } }
  expect(isUnread(state, 'old', 90)).toBe(false)
  expect(isUnread(state, 'new', 150)).toBe(true)
  expect(isUnread(state, 'a', 200)).toBe(false)
  expect(isUnread(state, 'a', 201)).toBe(true)
  expect(isUnread(state, 'b', 50)).toBe(true)
})
