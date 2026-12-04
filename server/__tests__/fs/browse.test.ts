import { expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { complete, expand } from '../../fs/browse'

test('expand handles ~ and relative segments', () => {
  expect(expand('~')).toBe(homedir())
  expect(expand('~/a/../b')).toBe(join(homedir(), 'b'))
})

test('complete lists folders by prefix first, then substring, never files or skipped dirs', async () => {
  const root = mkdtempSync(join(tmpdir(), 'razh-fs-'))
  for (const d of ['acme-portal', 'acme-landing', 'my-acme', 'node_modules', 'other']) mkdirSync(join(root, d))
  writeFileSync(join(root, 'acme-file.txt'), '')
  const { entries } = await complete(`${root}/acme`)
  expect(entries.map((e) => e.name)).toEqual(['acme-landing', 'acme-portal', 'my-acme'])
  const all = await complete(`${root}/`)
  expect(all.entries.map((e) => e.name)).not.toContain('node_modules')
})

test('@ mentions find folders too, shallow and by name first', async () => {
  const { findFiles, foldersOf } = await import('../../fs/browse')
  expect(foldersOf(['src/app/Shell.tsx', 'src/main.tsx', 'README.md'])).toEqual(['src/', 'src/app/'])

  const root = mkdtempSync(join(tmpdir(), 'razh-at-'))
  for (const d of ['src/features/sessions', 'src/lib', 'server']) mkdirSync(join(root, d), { recursive: true })
  for (const f of ['src/features/sessions/list.ts', 'src/lib/api.ts', 'server/index.ts', 'sessions.md']) writeFileSync(join(root, f), '')
  const top = await findFiles(root, '')
  expect(top.slice(0, 2)).toEqual(['server/', 'src/'])
  const hits = await findFiles(root, 'sessions')
  // The folder named "sessions" leads, then the file named so, then paths that only contain it.
  expect(hits).toEqual(['src/features/sessions/', 'sessions.md', 'src/features/sessions/list.ts'])
})
