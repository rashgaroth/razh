import { expect, test } from 'bun:test'
import { countWords, parsePrompt } from '../../usage/prompts'

const user = (extra: Record<string, unknown>, content: unknown = 'fix the login bug please') =>
  JSON.stringify({
    type: 'user',
    uuid: 'u-1',
    sessionId: 'sess-1',
    timestamp: '2026-12-01T10:00:00.000Z',
    message: { role: 'user', content },
    ...extra,
  })

test('prompts from the phone, the terminal and the desktop app are sourced', () => {
  expect(parsePrompt(user({ entrypoint: 'sdk-ts', clientPlatform: 'ios', turnOrigin: 'human' }, [{ type: 'text', text: 'ship it' }]))).toEqual({
    id: 'u-1',
    session_id: 'sess-1',
    provider: 'claude',
    source: 'phone',
    ts: Date.parse('2026-12-01T10:00:00.000Z'),
    words: 2,
  })
  expect(parsePrompt(user({ entrypoint: 'cli', promptSource: 'typed' }))?.source).toBe('terminal')
  expect(parsePrompt(user({ entrypoint: 'claude-desktop' }))?.source).toBe('desktop')
})

test('RAZH and other SDK prompts are left to the socket', () => {
  expect(parsePrompt(user({ entrypoint: 'sdk-ts', turnOrigin: 'human' }))).toBeNull()
  expect(parsePrompt(user({ entrypoint: 'sdk-cli' }))).toBeNull()
})

test('turns the person did not type are skipped', () => {
  expect(parsePrompt(user({ entrypoint: 'cli', isMeta: true }))).toBeNull()
  expect(parsePrompt(user({ entrypoint: 'cli', isSidechain: true }))).toBeNull()
  expect(parsePrompt(user({ entrypoint: 'cli', isCompactSummary: true }))).toBeNull()
  expect(parsePrompt(user({ entrypoint: 'cli', turnOrigin: 'task_notification' }))).toBeNull()
  expect(parsePrompt(user({ entrypoint: 'cli' }, [{ type: 'tool_result', tool_use_id: 't', content: 'ok' }]))).toBeNull()
  expect(parsePrompt(user({ entrypoint: 'cli' }, '<command-name>/clear</command-name>'))).toBeNull()
  expect(parsePrompt(user({ entrypoint: 'cli' }, '[Request interrupted by user]'))).toBeNull()
  expect(parsePrompt(JSON.stringify({ type: 'assistant', entrypoint: 'cli' }))).toBeNull()
  expect(parsePrompt('{"type":"user", broken')).toBeNull()
})

test('words are split on any whitespace', () => {
  expect(countWords('  one\ttwo\n\nthree  ')).toBe(3)
  expect(countWords('')).toBe(0)
})
