import { expect, mock, test } from 'bun:test'
import * as sdk from '@anthropic-ai/claude-agent-sdk'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// The CLI is replaced by one that answers the first message it reads and then waits, like a live CLI between
// messages; close ends it.
mock.module('@anthropic-ai/claude-agent-sdk', () => ({
  ...sdk,
  query: ({ prompt }: { prompt: AsyncIterable<unknown> }) => {
    const input = prompt[Symbol.asyncIterator]()
    let replied = false
    let end: (v: IteratorResult<unknown>) => void = () => {}
    return {
      close: () => end({ done: true, value: undefined }),
      [Symbol.asyncIterator]: () => ({
        next: async () => {
          if (replied) return new Promise((r) => (end = r))
          await input.next()
          replied = true
          return { done: false, value: { type: 'result', subtype: 'success', is_error: false, result: 'All green.', total_cost_usd: 0 } }
        },
      }),
    }
  },
}))
const { createRunner } = await import('../../claude/runner')

const newSession = { cwd: '/work/app', permissionMode: 'default' as const }
const settle = () => new Promise((r) => setTimeout(r, 10))

test('a run the scheduler started ends with its turn, while a chat stays up for the next message', async () => {
  const runner = createRunner(() => {}, join(mkdtempSync(join(tmpdir(), 'razh-scheduled-')), 'modes.json'))
  await runner.send('11111111-1111-4111-8111-111111111111', 'Run the tests', { newSession, scheduled: true })
  await runner.send('22222222-2222-4222-8222-222222222222', 'Hello', { newSession })
  await settle()
  expect(runner.statuses()).toEqual({ '22222222-2222-4222-8222-222222222222': 'idle' })
  runner.stop('22222222-2222-4222-8222-222222222222')
})
