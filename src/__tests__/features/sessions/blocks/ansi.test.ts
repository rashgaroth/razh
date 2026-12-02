import { expect, test } from 'bun:test'
import { parseTerminal } from '@/features/sessions/blocks/ansi'

const plain = (text: string) => parseTerminal(text).map((l) => l.map((s) => s.text).join(''))

test('parseTerminal replays carriage returns, erases and SGR styles', () => {
  // Progress bars redraw one line with \r; only the final state survives.
  expect(plain('[download]   1.0% of 5MiB\r[download]  50.0% of 5MiB\r[download] 100.0% of 5MiB\nDone\n')).toEqual(['[download] 100.0% of 5MiB', 'Done'])
  // A shorter redraw keeps the tail unless the line is erased.
  expect(plain('abcdef\rXY')).toEqual(['XYcdef'])
  expect(plain('abcdef\rXY\x1b[K')).toEqual(['XY'])
  expect(plain('ab\bc')).toEqual(['ac'])
  expect(plain('a\r\nb')).toEqual(['a', 'b'])

  const [line] = parseTerminal('\x1b[36;1mcyan\x1b[0m plain \x1b[38;5;196mred\x1b[38;2;1;2;3mrgb')
  expect(line.map((s) => [s.text, s.style])).toEqual([
    ['cyan', { fg: 'var(--term-6)', bold: true }],
    [' plain ', {}],
    ['red', { fg: 'rgb(255 0 0)' }],
    ['rgb', { fg: 'rgb(1 2 3)' }],
  ])
  // OSC titles and unknown escapes vanish.
  expect(plain('\x1b]0;title\x07hi\x1b[?25l')).toEqual(['hi'])
})
