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
