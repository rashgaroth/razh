import { expect, test } from 'bun:test'
import type { WAMessage } from 'baileys'
import { textOf } from '../../inbox/whatsapp'

test('textOf reads plain, extended and caption text', () => {
  const m = (message: WAMessage['message']) => ({ key: {}, message }) as WAMessage
  expect(textOf(m({ conversation: ' hi ' }))).toBe('hi')
  expect(textOf(m({ extendedTextMessage: { text: 'reply' } }))).toBe('reply')
  expect(textOf(m({ imageMessage: { caption: 'look' } }))).toBe('look')
  expect(textOf(m({}))).toBe('')
})
