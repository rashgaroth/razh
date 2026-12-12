import { expect, test } from 'bun:test'
import { pushQueue, userMessage } from '../../claude/runner'

test('pushQueue yields items pushed before and after iteration starts, then ends on close', async () => {
  const q = pushQueue<number>()
  q.push(1)
  const seen: number[] = []
  const done = (async () => {
    for await (const n of q) seen.push(n)
  })()
  await Promise.resolve()
  q.push(2)
  q.push(3)
  await new Promise((r) => setTimeout(r, 0))
  q.close()
  await done
  expect(seen).toEqual([1, 2, 3])
})

test('userMessage puts attachments before the text', () => {
  const m = userMessage('what is this?', [
    { kind: 'image', name: 'a.png', mediaType: 'image/png', data: 'AAAA' },
    { kind: 'pdf', name: 'spec.pdf', mediaType: 'application/pdf', data: 'BBBB' },
  ])
  expect(m.message.content).toEqual([
    { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } },
    { type: 'document', title: 'spec.pdf', source: { type: 'base64', media_type: 'application/pdf', data: 'BBBB' } },
    { type: 'text', text: 'what is this?' },
  ])
  expect(userMessage('hi').message.content).toBe('hi')
  // A long paste goes as a plain-text document.
  expect(userMessage('', [{ kind: 'text', name: 'Pasted text 1', mediaType: 'text/plain', data: 'line 1\nline 2' }]).message.content).toEqual([
    { type: 'document', title: 'Pasted text 1', source: { type: 'text', media_type: 'text/plain', data: 'line 1\nline 2' } },
  ])
  // An image with no text sends no empty text block.
  expect(userMessage('', [{ kind: 'image', name: 'a.png', mediaType: 'image/png', data: 'AAAA' }]).message.content).toHaveLength(1)
})
