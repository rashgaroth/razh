import { expect, test } from 'bun:test'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createFolderTags } from '../../fs/tags'

test('folder tags persist, clear, and drop unknown colors from the file', async () => {
  const file = join(await mkdtemp(join(tmpdir(), 'razh-tags-')), 'folder-tags.json')
  await writeFile(file, JSON.stringify({ '/a': 'red', '/b': 'magenta' }))
  const tags = createFolderTags(file)
  expect(tags.all()).toEqual({ '/a': 'red' })

  tags.set('/c', 'green')
  tags.set('/a', null)
  expect(createFolderTags(file).all()).toEqual({ '/c': 'green' })
})
