import { expect, test } from 'bun:test'
import { carriedMode } from '@/features/sessions/useLiveSession'

test('a new session keeps a mode the app offers, and leaves the rest to the New session default', () => {
  expect(carriedMode('bypassPermissions')).toBe('bypassPermissions')
  expect(carriedMode('default')).toBe('default')
  // While planning, the mode the plan returns to.
  expect(carriedMode('plan', 'bypassPermissions')).toBe('bypassPermissions')
  // The CLI's own modes and unknown ones are not Ask.
  expect(carriedMode('auto' as never)).toBeUndefined()
  expect(carriedMode('plan')).toBeUndefined()
  expect(carriedMode(undefined)).toBeUndefined()
})
