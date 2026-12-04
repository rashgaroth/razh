import { expect, test } from 'bun:test'
import { countIn, findMatches, findPattern, startAt } from '@/features/sessions/chat/find'
import type { HistoryMessage } from '@/lib/types'

const plain = { matchCase: false, wholeWord: false, regex: false }
const msg = (text: string, extra: HistoryMessage['content'] = []): HistoryMessage => ({ uuid: text, type: 'assistant', content: [{ type: 'text', text }, ...extra] })

test('plain text is escaped, case is ignored unless asked', () => {
  expect(countIn('a.b A.B axb', findPattern('a.b', plain).re!)).toBe(2)
  expect(countIn('a.b A.B', findPattern('a.b', { ...plain, matchCase: true }).re!)).toBe(1)
})

test('whole words and regular expressions work like an editor', () => {
  expect(countIn('cat category cat', findPattern('cat', { ...plain, wholeWord: true }).re!)).toBe(2)
  expect(countIn('id 42, id 7', findPattern('id \\d+', { ...plain, regex: true }).re!)).toBe(2)
  expect(findPattern('(', { ...plain, regex: true }).error).toBeTruthy()
  expect(findPattern('', plain)).toEqual({})
})

test('a pattern that can match nothing does not loop', () => {
  expect(countIn('aaa', findPattern('b*', { ...plain, regex: true }).re!)).toBe(0)
})

test('matches are listed per row in reading order, tool output left out', () => {
  const rows = [msg('foo bar'), msg('no', [{ type: 'tool_result', tool_use_id: 'x', is_error: false, content: 'foo foo' }]), msg('foo foo')]
  const matches = findMatches(rows, findPattern('foo', plain).re)
  expect(matches).toEqual([
    { row: 0, nth: 0 },
    { row: 2, nth: 0 },
    { row: 2, nth: 1 },
  ])
  expect(startAt(matches, 1)).toBe(1)
  expect(startAt(matches, 9)).toBe(0)
})
