import { expect, test } from 'bun:test'
import { fillLevel } from '@/features/sessions/chat/contextFill'

test('the warning is amber from 60% and red from 80%', () => {
  expect(fillLevel(0)).toBeUndefined()
  expect(fillLevel(59.9)).toBeUndefined()
  expect(fillLevel(60)).toBe('warn')
  expect(fillLevel(79.9)).toBe('warn')
  expect(fillLevel(80)).toBe('full')
  expect(fillLevel(100)).toBe('full')
})
