import { expect, test } from 'bun:test'
import { procsOf } from '@/features/sessions/support/terminal/procs'
import type { Shell } from '@/features/sessions/support/useSessionContext'
import type { Block } from '@/lib/types'

const call = (id: string, command: string, description?: string) =>
  ({ type: 'tool_use', id, name: 'Bash', input: { command, description } }) as Extract<Block, { type: 'tool_use' }>
const shell = (taskId: string, status: Shell['status'], outputTail?: string): Shell => ({ taskId, toolUseId: `t-${taskId}`, command: 'bun dev', status, startedAt: 10_000, outputTail })

test('pairs foreground calls with output files in start order, then lists shells', () => {
  const now = 100_000
  const { running, ended } = procsOf(
    [call('a', 'bun test', 'Run tests'), call('b', 'bun run build')],
    [{ taskId: 'f1', startedAt: now - 5_000, outputTail: 'pass\n' }],
    [shell('s1', 'running', 'listening on :4317\n'), shell('s2', 'failed')],
    now,
  )
  expect(running.map((p) => [p.id, p.title, p.meta, p.output])).toEqual([
    ['a', 'Run tests', '5s', 'pass\n'],
    // No output file yet: still listed, with nothing to show.
    ['b', 'bun run build', 'Now', undefined],
    ['s1', 'bun dev', '2m', 'listening on :4317\n'],
  ])
  expect(ended.map((p) => [p.id, p.meta, p.output])).toEqual([['s2', 'Failed', '']])
})
