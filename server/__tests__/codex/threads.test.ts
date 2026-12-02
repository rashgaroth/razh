import { expect, test } from 'bun:test'
import { toMessage, unwrapShell } from '../../codex/threads'

test('shell wrapper is stripped from commands', () => {
  expect(unwrapShell('/bin/zsh -lc "rg -n \\"premium\\" MEMORY.md"')).toBe('rg -n "premium" MEMORY.md')
  expect(unwrapShell('ls -la')).toBe('ls -la')
})

test('codex items map onto chat blocks', () => {
  expect(toMessage({ type: 'userMessage', id: 'u', content: [{ type: 'text', text: 'hi' }] })).toEqual({
    uuid: 'u',
    type: 'user',
    content: [{ type: 'text', text: 'hi' }],
  })
  const cmd = toMessage({ type: 'commandExecution', id: 'c', command: '/bin/zsh -lc "false"', cwd: '/p', aggregatedOutput: 'boom', exitCode: 1 })
  expect(cmd?.content).toEqual([
    { type: 'tool_use', id: 'c', name: 'Bash', input: { command: 'false', cwd: '/p' } },
    { type: 'tool_result', tool_use_id: 'c', is_error: true, content: 'boom' },
  ])
  // Empty reasoning (no summary) is dropped rather than shown as a blank row.
  expect(toMessage({ type: 'reasoning', id: 'r', summary: [], content: [] })).toBeNull()
  expect(toMessage({ type: 'somethingNew', id: 'x' })).toBeNull()
})
