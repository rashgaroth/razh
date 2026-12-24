import { expect, test } from 'bun:test'
import { applyTask, keepRunning } from '../../claude/subagents'

const started = { subtype: 'task_started', task_id: 'a1', tool_use_id: 'toolu_1', task_type: 'local_agent', subagent_type: 'Explore', description: 'Map auth' }

test('an agent starts, reports progress and settles', () => {
  let list = applyTask([], started, 100)
  expect(list).toEqual([{ id: 'a1', toolUseId: 'toolu_1', type: 'Explore', description: 'Map auth', status: 'running', startedAt: 100, toolUses: 0, tokens: 0 }])
  list = applyTask(list, { subtype: 'task_progress', task_id: 'a1', description: 'Reading auth.ts', summary: 'Tracing login', last_tool_name: 'Read', usage: { total_tokens: 900, tool_uses: 2 } })
  expect(list[0]).toMatchObject({ activity: 'Reading auth.ts', summary: 'Tracing login', lastTool: 'Read', tokens: 900, toolUses: 2, status: 'running' })
  list = applyTask(list, { subtype: 'task_updated', task_id: 'a1', patch: { status: 'completed', end_time: 500 } })
  list = applyTask(list, { subtype: 'task_notification', task_id: 'a1', status: 'completed', summary: 'Auth lives in server/auth.' })
  expect(list[0]).toMatchObject({ status: 'completed', endedAt: 500, summary: 'Auth lives in server/auth.' })
})

test('shells, unknown tasks and repeats leave the list as it was', () => {
  const one = applyTask([], started)
  expect(applyTask(one, { subtype: 'task_started', task_id: 's1', task_type: 'local_bash', description: 'npm run dev' })).toBe(one)
  expect(applyTask(one, { subtype: 'task_progress', task_id: 'nope' })).toBe(one)
  expect(applyTask(one, started)).toBe(one)
})

test('killed reads as stopped, failed as failed', () => {
  const one = applyTask([], started)
  expect(applyTask(one, { subtype: 'task_updated', task_id: 'a1', patch: { status: 'killed' } })[0].status).toBe('stopped')
  expect(applyTask(one, { subtype: 'task_notification', task_id: 'a1', status: 'failed' })[0].status).toBe('failed')
})

test('a new prompt keeps only agents still running', () => {
  const two = applyTask(applyTask([], started), { ...started, task_id: 'a2' })
  const done = applyTask(two, { subtype: 'task_updated', task_id: 'a1', patch: { status: 'completed' } })
  expect(keepRunning(done).map((a) => a.id)).toEqual(['a2'])
  expect(keepRunning(two)).toBe(two)
})
