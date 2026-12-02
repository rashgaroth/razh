import { expect, test } from 'bun:test'
import { mergeTimeline } from '@/features/sessions/timeline'
import type { HistoryMessage } from '@/lib/types'

const user = (uuid: string, text: string, sentAfter?: number): HistoryMessage => ({ uuid, type: 'user', content: [{ type: 'text', text }], sentAfter })
const tool = (uuid: string): HistoryMessage => ({ uuid, type: 'assistant', content: [{ type: 'tool_use', id: uuid, name: 'Write', input: {} }] })

test('a history reload mid-turn does not show the sent message twice', () => {
  const disk = [user('a', 'hi'), tool('t1'), user('b', 'btw iso'), tool('t2')]
  const tail = [user('local-1', 'btw iso', 2), tool('t2'), tool('t3')]
  expect(mergeTimeline(disk, tail).map((m) => m.uuid)).toEqual(['a', 't1', 'b', 't2', 't3'])
})

test('the same text sent again stays until its own copy reaches the transcript', () => {
  const disk = [user('a', 'ok'), tool('t1')]
  // "ok" was sent earlier too; this one is new, so it must not match the old copy.
  expect(mergeTimeline(disk, [user('local-1', 'ok', 2)]).map((m) => m.uuid)).toEqual(['a', 't1', 'local-1'])
  // Two identical optimistic messages, only one on disk yet.
  const disk2 = [...disk, user('b', 'ok')]
  expect(mergeTimeline(disk2, [user('local-1', 'ok', 2), user('local-2', 'ok', 2)]).map((m) => m.uuid)).toEqual(['a', 't1', 'b', 'local-2'])
})
