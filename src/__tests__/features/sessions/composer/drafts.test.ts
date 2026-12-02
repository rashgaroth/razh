import { expect, test } from 'bun:test'

// Bun has no localStorage; an in-memory one lets persist run as in the browser.
const mem = new Map<string, string>()
globalThis.localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
} as Storage
const { useDrafts } = await import('@/features/sessions/composer/drafts')

test('drafts keep text and attachments per session, drop emptied ones, and persist text only', () => {
  const { setText, setAttachments } = useDrafts.getState()
  setText('a', 'half a thought')
  setText('b', 'other room')
  setAttachments('a', [{ id: '1', kind: 'image', name: 'x', mediaType: 'image/png', data: 'AAAA', url: 'blob:x', n: 1 }])
  expect(useDrafts.getState().text).toEqual({ a: 'half a thought', b: 'other room' })
  expect(useDrafts.getState().attachments.a).toHaveLength(1)

  setText('a', '')
  setAttachments('a', (list) => list.filter((f) => f.id !== '1'))
  expect(useDrafts.getState().text).toEqual({ b: 'other room' })
  expect(useDrafts.getState().attachments.a).toBeUndefined()

  // Only the text reaches storage, never the attachments' base64.
  expect(JSON.parse(mem.get('razh:drafts')!).state).toEqual({ text: { b: 'other room' } })
})
