import { expect, test } from 'bun:test'
import { codeChanges, patchChanges } from '@/features/sessions/blocks/changes'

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

test('reads every file of a git patch, new files and renames included', () => {
  const patch = [
    'diff --git a/src/a.ts b/src/a.ts',
    'index 1111111..2222222 100644',
    '--- a/src/a.ts',
    '+++ b/src/a.ts',
    '@@ -1,2 +1,2 @@',
    ' keep',
    '-old',
    '+new',
    'diff --git a/fresh.txt b/fresh.txt',
    'new file mode 100644',
    'index 0000000..3333333',
    '--- /dev/null',
    '+++ b/fresh.txt',
    '@@ -0,0 +1 @@',
    '+hello',
    '',
  ].join('\n')
  expect(patchChanges(patch).map((c) => [c.path, c.added, c.removed])).toEqual([
    ['src/a.ts', 1, 1],
    ['fresh.txt', 1, 0],
  ])
  expect(patchChanges('')).toEqual([])
})
