import { expect, test } from 'bun:test'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTodoStore, MAX_TEXT } from '../../todos/store'

test('to-dos add without repeats, tick, persist, remove and clear', async () => {
  const file = join(await mkdtemp(join(tmpdir(), 'razh-todos-')), 'todos.json')
  const changed: string[] = []
  const store = createTodoStore(file, (id) => changed.push(id))

  const added = store.add('s1', ['  Open   /settings ', 'Test the upload', '', 'open /settings', 'x'.repeat(MAX_TEXT + 10)])
  expect(added.map((t) => t.text)).toEqual(['Open /settings', 'Test the upload', 'x'.repeat(MAX_TEXT)])
  expect(store.list('s2')).toEqual([])
  expect(changed).toEqual(['s1'])

  const [first] = added
  expect(store.setDone('s1', first!.id, true)?.doneAt).toBeNumber()
  // A ticked item no longer blocks the same text from coming back.
  expect(store.add('s1', ['Open /settings'])).toHaveLength(1)
  expect(store.setDone('s1', 'missing', true)).toBeUndefined()

  const again = createTodoStore(file)
  expect(again.list('s1').filter((t) => t.done).map((t) => t.id)).toEqual([first!.id])
  expect(again.clearDone('s1')).toBe(1)
  expect(again.remove('s1', added[1]!.id)).toBe(true)
  expect(again.remove('s1', added[1]!.id)).toBe(false)
  expect(createTodoStore(file).list('s1')).toHaveLength(2)
})

test('a note follows its chat to the session it continues in', async () => {
  const file = join(await mkdtemp(join(tmpdir(), 'razh-todos-')), 'todos.json')
  const store = createTodoStore(file)
  store.add('old', ['Test the login on staging'])
  store.move('old', 'new')
  expect(store.list('old')).toEqual([])
  expect(store.list('new').map((t) => t.text)).toEqual(['Test the login on staging'])
})

test('clear empties a note, open and ticked items alike, and it stays empty on disk', async () => {
  const file = join(await mkdtemp(join(tmpdir(), 'razh-todos-')), 'todos.json')
  const store = createTodoStore(file)
  const [a] = store.add('s1', ['One', 'Two'])
  store.setDone('s1', a!.id, true)
  store.add('s2', ['Other chat'])

  expect(store.clear('s1')).toBe(2)
  expect(store.clear('s1')).toBe(0)
  expect(createTodoStore(file).list('s1')).toEqual([])
  expect(createTodoStore(file).list('s2')).toHaveLength(1)
})
