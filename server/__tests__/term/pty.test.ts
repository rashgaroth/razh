import { expect, test } from 'bun:test'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTerminals, trimBuffer, type TermEvent } from '../../term/pty'

// macOS names a PTY /dev/ttysNNN, Linux /dev/pts/N.
const PTY = /\/dev\/(tty|pts)/

const until = async (check: () => boolean, ms = 5000) => {
  const end = Date.now() + ms
  while (!check()) {
    if (Date.now() > end) throw new Error('Timed out')
    await Bun.sleep(20)
  }
}

test('a shell runs input on a PTY, replays its output and reports its exit', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'razh-term-'))
  const events: TermEvent[] = []
  // A plain sh keeps the test free of the user's login profile.
  const terms = createTerminals((_id, e) => events.push(e), '/bin/sh')
  const output = () => events.flatMap((e) => (e.type === 'term-data' ? [e.data] : [])).join('')

  expect(terms.open('s1', dir, 80, 24)).toBeUndefined()
  terms.input('s1', 'pwd; tty\n')
  await until(() => output().includes(dir.split('/').pop()!) && PTY.test(output()))

  // Opening again attaches to the same shell and hands back what it printed.
  expect(terms.open('s1', dir, 100, 30)).toMatch(PTY)

  terms.kill('s1')
  await until(() => events.some((e) => e.type === 'term-exit'))
  expect(terms.open('s1', dir, 80, 24)).toBeUndefined()
  terms.kill('s1')
})

test('the buffer keeps the end, cut at a line', () => {
  expect(trimBuffer('abc', 10)).toBe('abc')
  expect(trimBuffer('one\ntwo\nthree', 9)).toBe('three')
  expect(trimBuffer('x'.repeat(20), 5)).toBe('xxxxx')
})
