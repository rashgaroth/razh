import { expect, mock, test } from 'bun:test'
import * as sdk from '@anthropic-ai/claude-agent-sdk'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// A CLI whose first turn spawns one agent that finishes, and whose second turn spawns none.
mock.module('@anthropic-ai/claude-agent-sdk', () => ({
  ...sdk,
  query: ({ prompt }: { prompt: AsyncIterable<unknown> }) => {
    const input = prompt[Symbol.asyncIterator]()
    const turns = [
      [
        { type: 'system', subtype: 'task_started', task_id: 'a1', tool_use_id: 'toolu_1', task_type: 'local_agent', subagent_type: 'Explore', description: 'Map auth' },
        { type: 'system', subtype: 'task_progress', task_id: 'a1', description: 'Reading auth.ts', usage: { total_tokens: 10, tool_uses: 1 } },
        { type: 'system', subtype: 'task_notification', task_id: 'a1', status: 'completed', summary: 'Done.' },
        { type: 'result', subtype: 'success', is_error: false, result: 'Mapped.', total_cost_usd: 0 },
      ],
      [{ type: 'result', subtype: 'success', is_error: false, result: 'Hi.', total_cost_usd: 0 }],
    ]
    let queue: unknown[] = []
    let end: (v: IteratorResult<unknown>) => void = () => {}
    return {
      close: () => end({ done: true, value: undefined }),
      [Symbol.asyncIterator]: () => ({
        next: async () => {
          if (!queue.length) {
            const turn = turns.shift()
            if (!turn) return new Promise((r) => (end = r))
            await input.next()
            queue = turn
          }
          return { done: false, value: queue.shift() }
        },
      }),
    }
  },
}))
const { createRunner } = await import('../../claude/runner')

const id = '55555555-5555-4555-8555-555555555555'
const settle = () => new Promise((r) => setTimeout(r, 20))

test("a turn's agents reach the view, survive a reload, and leave with the next prompt", async () => {
  const lists: string[][] = []
  const runner = createRunner(
    (_, e) => e.type === 'agents' && lists.push(e.agents.map((a) => `${a.id}:${a.status}:${a.activity ?? ''}`)),
    join(mkdtempSync(join(tmpdir(), 'razh-agents-')), 'modes.json'),
  )
  await runner.send(id, 'Map the auth code', { newSession: { cwd: '/work/app', permissionMode: 'default' } })
  await settle()
  expect(lists).toEqual([['a1:running:'], ['a1:running:Reading auth.ts'], ['a1:completed:Reading auth.ts']])
  // A view opened now still gets the finished agent's tab.
  expect(runner.snapshot(id).find((e) => e.type === 'agents')).toMatchObject({ agents: [{ id: 'a1', status: 'completed' }] })
  await runner.send(id, 'Thanks', {})
  await settle()
  expect(lists.at(-1)).toEqual([])
  expect(runner.snapshot(id).some((e) => e.type === 'agents')).toBe(false)
  runner.stop(id)
})
