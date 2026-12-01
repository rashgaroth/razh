import { expect, test } from 'bun:test'
import { codeChanges } from './codeChange'

const stats = (cs: ReturnType<typeof codeChanges>) => cs.map((c) => [c.path, c.added, c.removed, c.snippet])

test('codeChanges reads Claude and Codex edits into diffs', () => {
  expect(stats(codeChanges('Edit', { file_path: '/a.ts', old_string: 'const a = 1\nkeep()', new_string: 'const a = 2\nkeep()' }))).toEqual([['/a.ts', 1, 1, true]])
  expect(stats(codeChanges('Write', { file_path: '/b.py', content: 'print(1)\nprint(2)\n' }))).toEqual([['/b.py', 2, 0, false]])
  expect(
    stats(
      codeChanges('Edit', {
        file_path: 'x',
        changes: [
          { path: '/n.md', kind: 'add', diff: '# Notes\n- codex\n' },
          { path: '/u.ts', kind: 'update', diff: '@@ -1,2 +1,2 @@\n-old\n+new\n same\n' },
        ],
      }),
    ),
  ).toEqual([
    ['/n.md', 2, 0, false],
    ['/u.ts', 1, 1, false],
  ])
  expect(codeChanges('Edit', { file_path: '/a.ts' })).toEqual([])
})
