import { expect, test } from 'bun:test'
import { normalizeMessageContent } from 'baileys'
import { textOf } from '../../inbox/whatsapp'

test('textOf reads plain, extended and caption text', () => {
  expect(textOf({ conversation: ' hi ' })).toBe('hi')
  expect(textOf({ extendedTextMessage: { text: 'reply' } })).toBe('reply')
  expect(textOf({ imageMessage: { caption: 'look' } })).toBe('look')
  expect(textOf({})).toBe('')
})

test('a disappearing or view-once message reads once unwrapped', () => {
  expect(textOf(normalizeMessageContent({ ephemeralMessage: { message: { conversation: 'checkout broken' } } }))).toBe('checkout broken')
  expect(textOf(normalizeMessageContent({ viewOnceMessageV2: { message: { imageMessage: { caption: 'see this' } } } }))).toBe('see this')
})
