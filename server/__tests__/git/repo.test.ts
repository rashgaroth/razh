import { afterAll, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { action, branches, diff, git, log, parseRefs, parseStatus, repos, selectedDiff, status } from '../../git/repo'

const root = realpathSync(mkdtempSync(join(tmpdir(), 'razh-git-')))
afterAll(() => rmSync(root, { recursive: true, force: true }))

// A folder of repos: one working repo cloned from a bare remote, plus a plain folder.
const remote = join(root, 'remote.git')
const work = join(root, 'projects', 'app')
mkdirSync(join(root, 'projects', 'notes'), { recursive: true })
const id = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com']

async function setup() {
  await git(['init', '-q', '--bare', '-b', 'main', remote], root, { write: true })
  await git(['clone', '-q', remote, work], root, { write: true })
  await git(['config', 'user.name', 'Test'], work, { write: true })
  await git(['config', 'user.email', 'test@example.com'], work, { write: true })
  writeFileSync(join(work, 'a.txt'), 'one\n')
  await git(['add', 'a.txt'], work, { write: true })
  await git([...id, 'commit', '-qm', 'first'], work, { write: true })
  await git(['push', '-q', '-u', 'origin', 'main'], work, { write: true })
}
const ready = setup()

test('finds the repo holding a folder, or the repos below a folder of repos', async () => {
  await ready
  expect(await repos(join(work))).toEqual({ inside: true, repos: [{ path: work, name: 'app' }] })
  expect(await repos(join(root, 'projects'))).toEqual({ inside: false, repos: [{ path: work, name: 'app' }] })
})

test('refuses a path that is not a repo top folder', async () => {
  await ready
  await expect(status(join(root, 'projects'))).rejects.toThrow('No git repository')
  await expect(status('relative/path')).rejects.toThrow('No git repository')
})

test('parses porcelain v2: staged, unstaged, untracked, renamed, branch counts', () => {
  const out = [
    '# branch.oid abc',
    '# branch.head feature/x y',
    '# branch.upstream origin/feature/x y',
    '# branch.ab +2 -1',
    '1 M. N... 100644 100644 100644 h1 h2 staged file.ts',
    '1 .M N... 100644 100644 100644 h1 h2 work.ts',
    '1 MM N... 100644 100644 100644 h1 h2 both.ts',
    '2 R. N... 100644 100644 100644 h1 h2 R100 new name.ts',
    'old name.ts',
    'u UU N... 100644 100644 100644 100644 h1 h2 h3 conflict.ts',
    '? fresh.ts',
    '',
  ].join('\0')
  const s = parseStatus(out)
  expect(s).toMatchObject({ branch: 'feature/x y', upstream: 'origin/feature/x y', ahead: 2, behind: 1, detached: false })
  expect(s.files).toEqual([
    { path: 'staged file.ts', code: 'M', staged: true, unstaged: false, untracked: false },
    { path: 'work.ts', code: 'M', staged: false, unstaged: true, untracked: false },
    { path: 'both.ts', code: 'M', staged: true, unstaged: true, untracked: false },
    { path: 'new name.ts', oldPath: 'old name.ts', code: 'R', staged: true, unstaged: false, untracked: false },
    { path: 'conflict.ts', code: 'U', staged: false, unstaged: true, untracked: false },
    { path: 'fresh.ts', code: 'A', staged: false, unstaged: true, untracked: true },
  ])
})

test('reads refs from full decorations', () => {
  expect(parseRefs('HEAD -> refs/heads/main, refs/remotes/origin/main, refs/remotes/origin/HEAD, tag: refs/tags/v1')).toEqual([
    { name: 'main', kind: 'local', head: true },
    { name: 'origin/main', kind: 'remote' },
    { name: 'v1', kind: 'tag' },
  ])
})

test('stages, commits, then publishes and pushes', async () => {
  await ready
  writeFileSync(join(work, 'b.txt'), 'two\n')
  let s = await status(work)
  expect(s.files).toEqual([{ path: 'b.txt', code: 'A', staged: false, unstaged: true, untracked: true }])
  expect((await diff(work, { path: 'b.txt', untracked: true })).patch).toContain('+two')

  // A file left out of the commit stays changed, and nothing reaches the index before the commit.
  writeFileSync(join(work, 'a.txt'), 'one\nchanged\n')
  expect(await selectedDiff(work, ['b.txt'])).toContain('+two')
  expect(await selectedDiff(work, ['b.txt'])).not.toContain('changed')
  expect((await status(work)).files.every((f) => !f.staged)).toBe(true)

  await expect(action(work, { action: 'commit', summary: '  ', paths: ['b.txt'] })).rejects.toThrow('summary')
  await action(work, { action: 'commit', summary: 'second', description: 'body', paths: ['b.txt'] })
  expect((await status(work)).files).toEqual([{ path: 'a.txt', code: 'M', staged: false, unstaged: true, untracked: false }])
  await git(['checkout', '--', 'a.txt'], work, { write: true })
  s = await status(work)
  expect(s).toMatchObject({ branch: 'main', ahead: 1, behind: 0, files: [] })

  const history = await log(work)
  expect(history.commits.map((c) => [c.subject, c.unpushed])).toEqual([
    ['second', true],
    ['first', false],
  ])
  const shown = await diff(work, { commit: history.commits[0].sha })
  expect(shown.message).toBe('second\n\nbody')
  expect(shown.patch).toContain('+two')

  await action(work, { action: 'push' })
  expect((await status(work)).ahead).toBe(0)

  // A new branch has no upstream, so push publishes it.
  await action(work, { action: 'branch', name: 'feature/x' })
  expect((await status(work)).upstream).toBeUndefined()
  await action(work, { action: 'push' })
  expect((await status(work)).upstream).toBe('origin/feature/x')
  expect((await branches(work)).map((b) => `${b.remote ? 'r' : 'l'}:${b.name}`).sort()).toEqual([
    'l:feature/x',
    'l:main',
    'r:origin/feature/x',
    'r:origin/main',
  ])

  await action(work, { action: 'switch', branch: 'main' })
  expect((await status(work)).branch).toBe('main')
})

test('refuses bad names, paths and actions', async () => {
  await ready
  await expect(action(work, { action: 'branch', name: '--force' })).rejects.toThrow('Invalid branch name')
  await expect(action(work, { action: 'branch', name: 'bad..name' })).rejects.toThrow('not a valid branch name')
  await expect(action(work, { action: 'commit', summary: 'x', paths: ['../outside'] })).rejects.toThrow('Invalid path')
  await expect(diff(work, { path: '/etc/hosts', untracked: true })).rejects.toThrow('Invalid path')
  await expect(diff(work, { commit: 'HEAD; rm' })).rejects.toThrow('Invalid commit')
  await expect(action(work, { action: 'nope' })).rejects.toThrow('Unknown action')
})

test('reads a commit message out of a model reply', async () => {
  const { parseMessage } = await import('../../git/message')
  expect(parseMessage('```json\n{"summary": "Add git tab", "description": "Lets you stage."}\n```')).toEqual({ summary: 'Add git tab', description: 'Lets you stage.' })
  expect(parseMessage('Fix login\n\nToken expired too early.')).toEqual({ summary: 'Fix login', description: 'Token expired too early.' })
  expect(() => parseMessage('  ')).toThrow('no message')
})

test('commits a rename that is already staged', async () => {
  await ready
  await git(['mv', 'a.txt', 'c.txt'], work, { write: true })
  writeFileSync(join(work, 'c.txt'), 'one\nmoved\n')
  // The Git tab sends both paths of a rename; the old one is in neither the index nor the working tree.
  await action(work, { action: 'commit', summary: 'rename', paths: ['c.txt', 'a.txt'] })
  expect((await status(work)).files).toEqual([])
  const shown = await diff(work, { commit: (await log(work)).commits[0].sha })
  expect(shown.patch).toContain('+moved')
  expect(shown.patch).toContain('a.txt')
})
