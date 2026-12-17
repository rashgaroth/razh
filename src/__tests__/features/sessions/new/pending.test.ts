import { expect, test } from 'bun:test'

// Bun has no sessionStorage; an in-memory one stands in for the tab's.
const mem = new Map<string, string>()
globalThis.sessionStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
} as Storage

// A fresh module instance stands in for a reload of the page.
const reload = (n: number) => import(`@/features/sessions/new/pending.ts?reload=${n}`)

test('pending sessions survive a reload, and a sent first prompt is never sent again', async () => {
  const first = await reload(1)
  first.addPending({ sessionId: 'a', provider: 'claude', cwd: '/x', permissionMode: 'default', prompt: 'hi', createdAt: 1, attachments: [] })
  first.addPending({ sessionId: 'b', provider: 'claude', cwd: '/y', permissionMode: 'default', prompt: '', createdAt: 2 })
  expect(first.takePrompt('a')?.prompt).toBe('hi')

  const second = await reload(2)
  expect(second).not.toBe(first)
  expect(second.getPending('b')?.cwd).toBe('/y')
  expect(second.takePrompt('a')).toBeUndefined()
  // Start options go with every send, not just the first: a first message that never landed must not strand the next.
  expect(second.startOptions('b')).toEqual({ cwd: '/y', permissionMode: 'default' })
  expect(second.startOptions('b')?.cwd).toBe('/y')
  // Attachments are never written to storage.
  expect(mem.get('razh:pending')).not.toContain('attachments')
})

test('a Codex session has no start options, since its thread is created up front', async () => {
  const page = await reload(5)
  page.addPending({ sessionId: 'd', provider: 'codex', cwd: '/w', permissionMode: 'default', prompt: '', createdAt: 5 })
  expect(page.startOptions('d')).toBeUndefined()
})

test('a deleted session is forgotten, also after a reload', async () => {
  const first = await reload(3)
  first.addPending({ sessionId: 'c', provider: 'claude', cwd: '/z', permissionMode: 'default', prompt: '', createdAt: 3 })
  first.removePending(['c', 'unknown'])
  expect(first.getPending('c')).toBeUndefined()

  const second = await reload(4)
  expect(second.getPending('c')).toBeUndefined()
})
