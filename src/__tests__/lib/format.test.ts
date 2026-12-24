import { expect, test } from 'bun:test'
import { hours, projectName, shortPath, timeAgo } from '@/lib/format'

test('timeAgo picks the largest fitting unit', () => {
  const now = 1_000_000_000_000
  expect(timeAgo(now - 30_000, now)).toBe('30s ago')
  expect(timeAgo(now - 5 * 60_000, now)).toBe('5m ago')
  expect(timeAgo(now - 3 * 3_600_000, now)).toBe('3h ago')
  expect(timeAgo(now - 86_400_000, now)).toBe('yesterday')
})

test('paths', () => {
  expect(projectName('/Users/a/Documents/acme-portal')).toBe('acme-portal')
  expect(shortPath('/Users/a/Documents/acme-portal')).toBe('~/Documents/acme-portal')
})

test('money, tokens and model names', async () => {
  const { usd, compact, modelName } = await import('@/lib/format')
  expect(usd(3617.712)).toBe('$3,617.71')
  expect(usd(0.0091)).toBe('$0.009')
  expect(usd(0)).toBe('$0.00')
  expect(compact(1_234_000)).toBe('1.2M')
  expect(modelName('claude-opus-5-5')).toBe('Opus 5.5')
  expect(modelName('claude-haiku-4-5-20251001')).toBe('Haiku 4.5')
  expect(modelName('claude-fable-5')).toBe('Fable 5')
  expect(modelName('gpt-6-astra')).toBe('GPT-6 Astra')
  expect(modelName('gpt-5.5')).toBe('GPT-5.5')
  expect(modelName('codex-auto-review')).toBe('codex-auto-review')
})

test('hours shows minutes until there is a whole hour', () => {
  expect(hours(59)).toBe('0m')
  expect(hours(25 * 60)).toBe('25m')
  expect(hours(6 * 3600 + 40 * 60 + 30)).toBe('6h 40m')
})
