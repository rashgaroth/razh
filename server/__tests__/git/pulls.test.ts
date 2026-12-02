import { afterAll, expect, test } from 'bun:test'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { git } from '../../git/repo'
import { createPull, pulls, toPull } from '../../git/pulls'

const item = { number: 7, title: 'Add PRs', state: 'closed' as const, html_url: 'https://github.com/o/r/pull/7', updated_at: '2026-12-01T00:00:00Z' }

test('tells open, merged and closed pull requests apart', () => {
  expect(toPull({ ...item, state: 'open', body: 'Why', draft: true, user: { login: 'dwi' } })).toEqual({
    number: 7,
    title: 'Add PRs',
    body: 'Why',
    state: 'open',
    draft: true,
    url: 'https://github.com/o/r/pull/7',
    author: 'dwi',
    updatedAt: '2026-12-01T00:00:00Z',
  })
  expect(toPull({ ...item, pull_request: { merged_at: '2026-12-01T00:00:00Z' } }).state).toBe('merged')
  expect(toPull({ ...item, body: null, pull_request: { merged_at: null } })).toMatchObject({ state: 'closed', body: '', author: '' })
})

test('refuses bad input, and repos without a GitHub remote', async () => {
  const repo = realpathSync(mkdtempSync(join(tmpdir(), 'razh-pulls-')))
  afterAll(() => rmSync(repo, { recursive: true, force: true }))
  await git(['init', '-q', repo], repo, { write: true })
  await expect(pulls(repo, 'all', '1')).rejects.toThrow('Invalid state')
  await expect(pulls(repo, 'open', '0')).rejects.toThrow('Invalid page')
  await expect(pulls(repo, 'open', '1.5')).rejects.toThrow('Invalid page')
  await expect(pulls(repo, 'open', '1')).rejects.toThrow('Not a GitHub repository')
  await expect(createPull(repo, { head: '-x', base: 'main', title: 't' })).rejects.toThrow('Invalid branch name')
  await expect(createPull(repo, { head: 'main', base: 'main', title: 't' })).rejects.toThrow('different branch')
  await expect(createPull(repo, { head: 'feat', base: 'main', title: ' ' })).rejects.toThrow('Invalid title')
  await expect(createPull(repo, { head: 'feat', base: 'main', title: 't' })).rejects.toThrow('Not a GitHub repository')
})
