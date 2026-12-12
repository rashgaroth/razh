import { expect, test } from 'bun:test'
import { isLongPaste, pastedText } from '@/features/sessions/composer/attachments'

test('a paste is long past 2,000 characters or 40 lines', () => {
  expect(isLongPaste('short')).toBe(false)
  expect(isLongPaste('x'.repeat(2_000))).toBe(false)
  expect(isLongPaste('x'.repeat(2_001))).toBe(true)
  expect(isLongPaste(Array(40).fill('a').join('\n'))).toBe(false)
  expect(isLongPaste(Array(41).fill('a').join('\n'))).toBe(true)
})

test('pasted text is numbered after earlier pastes and refused past the limits', () => {
  const first = pastedText('one', []).added!
  expect(first).toMatchObject({ kind: 'text', name: 'Pasted text 1', mediaType: 'text/plain', data: 'one' })
  expect(pastedText('two', [first]).added!.name).toBe('Pasted text 2')
  expect(pastedText('x'.repeat(500_001), []).problem).toMatch(/over 500,000 characters/)
  expect(pastedText('x', Array(10).fill(first)).problem).toMatch(/Up to 10/)
})
