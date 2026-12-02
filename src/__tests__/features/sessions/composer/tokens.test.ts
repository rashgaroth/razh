import { expect, test } from 'bun:test'
import { continueList, hasPlan, insertToken, markerAt, markersIn, segments, stripPlan, toMarkdown, triggerAt } from '@/features/sessions/composer/tokens'

test('triggerAt finds a command or mention under the caret', () => {
  expect(triggerAt('/rev', 4)).toEqual({ kind: '/', query: 'rev', start: 0, end: 4 })
  expect(triggerAt('fix this\n@src/a', 15)).toEqual({ kind: '@', query: 'src/a', start: 9, end: 15 })
  expect(triggerAt('run /simp now', 9)).toEqual({ kind: '/', query: 'simp', start: 4, end: 9 })
  // Caret in the middle of a token still reports the whole token's end.
  expect(triggerAt('/review', 3)).toEqual({ kind: '/', query: 're', start: 0, end: 7 })
})

test('triggerAt ignores emails, paths and plain words', () => {
  expect(triggerAt('mail dwi@example.com', 20)).toBeUndefined()
  expect(triggerAt('cd /usr/bin', 11)).toBeUndefined()
  expect(triggerAt('hello', 5)).toBeUndefined()
  expect(triggerAt('/plan ', 6)).toBeUndefined()
})

test('insertToken replaces the token and puts the caret after a space', () => {
  const text = 'use /si please'
  const t = triggerAt(text, 7)!
  expect(insertToken(text, t, 'simplify')).toEqual({ text: 'use /simplify please', caret: 14 })
  expect(insertToken('@', triggerAt('@', 1)!, 'src/app.ts')).toEqual({ text: '@src/app.ts ', caret: 12 })
})

test('segments highlights known commands, /plan and mentions only', () => {
  const known = (n: string) => n === 'review'
  expect(segments('/review @a.ts /nope /plan', known)).toEqual([
    { text: '/review', kind: 'command' },
    { text: ' ' },
    { text: '@a.ts', kind: 'mention' },
    { text: ' /nope ' },
    { text: '/plan', kind: 'plan' },
  ])
  expect(segments('a@b.com', known)).toEqual([{ text: 'a@b.com' }])
})

test('plan detection and stripping', () => {
  expect(hasPlan('/plan build the thing')).toBe(true)
  expect(hasPlan('see /planner')).toBe(false)
  expect(stripPlan('/plan build the thing')).toBe('build the thing')
  expect(stripPlan('build /plan the thing')).toBe('build the thing')
  expect(stripPlan('/plan')).toBe('')
})

test('image markers: highlighted, ordered, found under the caret', () => {
  expect(segments('see [Image #2] and [Image #1]', () => false)).toEqual([
    { text: 'see ' },
    { text: '[Image #2]', kind: 'image' },
    { text: ' and ' },
    { text: '[Image #1]', kind: 'image' },
  ])
  expect(markersIn('[Image #2] x [Image #1] [Image #2]')).toEqual([2, 1])
  expect(markerAt('a [Image #3] b', 12)).toEqual({ n: 3, start: 2, end: 12 })
  expect(markerAt('a [Image #3] b', 2)).toBeUndefined()
})

test('segments: WhatsApp emphasis, code and list markers', () => {
  const none = () => false
  expect(segments('a *bold* _it_ ~gone~ `x*y*`', none)).toEqual([
    { text: 'a ' },
    { text: '*bold*', kind: 'bold' },
    { text: ' ' },
    { text: '_it_', kind: 'italic' },
    { text: ' ' },
    { text: '~gone~', kind: 'strike' },
    { text: ' ' },
    { text: '`x*y*`', kind: 'code' },
  ])
  // Not emphasis: inside words, padded with spaces, or across lines.
  expect(segments('snake_case_name 2 * 3 * 4 *a\nb*', none)).toEqual([{ text: 'snake_case_name 2 * 3 * 4 *a\nb*' }])
  expect(segments('- one\n  2. *two*', none)).toEqual([
    { text: '-', kind: 'list' },
    { text: ' one\n  ' },
    { text: '2.', kind: 'list' },
    { text: ' ' },
    { text: '*two*', kind: 'bold' },
  ])
})

test('continueList: next bullet or number, empty item ends the list', () => {
  expect(continueList('- milk', 6)).toEqual({ text: '- milk\n- ', caret: 9 })
  expect(continueList('intro\n1. a', 10)).toEqual({ text: 'intro\n1. a\n2. ', caret: 14 })
  expect(continueList('  9) x', 6)).toEqual({ text: '  9) x\n  10) ', caret: 13 })
  expect(continueList('1. a\n2. ', 8)).toEqual({ text: '1. a\n', caret: 5 })
  expect(continueList('plain text', 10)).toBeUndefined()
  // Splitting an item in the middle carries the rest to the new item.
  expect(continueList('- ab', 3)).toEqual({ text: '- a\n- b', caret: 6 })
})

test('toMarkdown turns WhatsApp emphasis into Markdown, leaving code alone', () => {
  expect(toMarkdown('*bold* and ~old~ and _it_')).toBe('**bold** and ~~old~~ and _it_')
  expect(toMarkdown('`a *b*` *c*')).toBe('`a *b*` **c**')
  expect(toMarkdown('2 * 3 * 4')).toBe('2 * 3 * 4')
  expect(toMarkdown('- item\n* also')).toBe('- item\n* also')
})
