import { expect, test } from 'bun:test'
import { hotkeyFor, keysOf } from '@/app/hotkeys'

const press = (key: string, mods: { shift?: boolean; alt?: boolean; meta?: boolean } = {}) =>
  hotkeyFor({ key, metaKey: mods.meta ?? true, ctrlKey: false, shiftKey: !!mods.shift, altKey: !!mods.alt })

test('shift tells the paired shortcuts apart', () => {
  expect(press('f')).toBe('find')
  expect(press('F', { shift: true })).toBe('search-sessions')
  expect(press('s')).toBe('session-panel')
  expect(press('S', { shift: true })).toBe('schedules')
  expect(press('g')).toBe('git')
  expect(press('j')).toBe('terminal-panel')
})

test('plain keys and Option combinations are left alone', () => {
  expect(press('f', { meta: false })).toBeUndefined()
  expect(press('f', { alt: true })).toBeUndefined()
  expect(press('x')).toBeUndefined()
})

test('shortcuts read the way macOS writes them', () => {
  expect(keysOf('search-sessions')).toBe('⌘⇧F')
  expect(keysOf('git')).toBe('⌘G')
})
