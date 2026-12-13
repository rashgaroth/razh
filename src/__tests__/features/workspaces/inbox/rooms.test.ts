import { expect, test } from 'bun:test'
import type { InboxMessage } from '@/features/workspaces/model'
import { byDay, dayLabel, roomsOf, startsRun } from '@/features/workspaces/inbox/rooms'

const msg = (id: string, chatId: string, receivedAt: number, extra: Partial<InboxMessage> = {}): InboxMessage => ({
  id,
  source: 'whatsapp',
  chatId,
  chatName: chatId === 'g1' ? 'Zeta Group' : undefined,
  sender: 'Ana',
  text: id,
  images: [],
  receivedAt,
  state: 'done',
  ...extra,
})

test('the inbox becomes rooms, newest room first, each read oldest first', () => {
  // Newest first, as the server sends it.
  const rooms = roomsOf([msg('c', 'g2', 300, { state: 'error' }), msg('b', 'g1', 200, { state: 'pending' }), msg('a', 'g1', 100, { state: 'processing' })])
  expect(rooms.map((r) => r.id)).toEqual(['g2', 'g1'])
  expect(rooms[1]).toMatchObject({ name: 'Zeta Group', toSort: 2, failed: 0 })
  expect(rooms[1]!.messages.map((m) => m.id)).toEqual(['a', 'b'])
  expect(rooms[1]!.last.id).toBe('b')
  // A chat with no name keeps its id.
  expect(rooms[0]).toMatchObject({ name: 'g2', failed: 1 })
})

test('days, day labels and sender runs', () => {
  const now = new Date(2026, 11, 13, 15).getTime()
  const today = new Date(2026, 11, 13, 9).getTime()
  const yesterday = new Date(2026, 11, 12, 22).getTime()
  const days = byDay([msg('a', 'g1', yesterday), msg('b', 'g1', today), msg('c', 'g1', today + 60_000)])
  expect(days.map((d) => d.messages.length)).toEqual([1, 2])
  expect(dayLabel(days[1]!.day, now)).toBe('Today')
  expect(dayLabel(days[0]!.day, now)).toBe('Yesterday')
  expect(dayLabel(new Date(2026, 0, 2).getTime(), now)).toBe('Jan 2')

  const first = msg('a', 'g1', today)
  expect(startsRun(first)).toBe(true)
  expect(startsRun(msg('b', 'g1', today + 60_000), first)).toBe(false)
  expect(startsRun(msg('b', 'g1', today + 6 * 60_000), first)).toBe(true)
  expect(startsRun(msg('b', 'g1', today + 60_000, { sender: 'Budi' }), first)).toBe(true)
})
