import { expect, test } from 'bun:test'
import { fileTouches, latestThinking } from './support'
import type { Block, HistoryMessage } from './types'

type ToolResult = Extract<Block, { type: 'tool_result' }>
const use = (id: string, name: string, input: Record<string, unknown>): HistoryMessage => ({
  uuid: id,
  type: 'assistant',
  content: [{ type: 'tool_use', id, name, input }],
})
const results = (entries: [string, string, boolean?][]) =>
  new Map<string, ToolResult>(entries.map(([id, content, err]) => [id, { type: 'tool_result', tool_use_id: id, content, is_error: !!err }]))

test('latestThinking gathers the last turn and says whether it is still current', () => {
  const think = (uuid: string, thinking: string, model = 'claude-opus-5-5'): HistoryMessage => ({ uuid, type: 'assistant', model, content: [{ type: 'thinking', thinking }] })
  const user = (uuid: string, text: string): HistoryMessage => ({ uuid, type: 'user', content: [{ type: 'text', text }] })
  const say = (uuid: string): HistoryMessage => ({ uuid, type: 'assistant', content: [{ type: 'text', text: 'Done.' }] })
  expect(latestThinking([user('1', 'hi'), think('2', 'old')])).toEqual({ thoughts: ['old'], model: 'claude-opus-5-5', latest: true })
  const turn = [user('1', 'hi'), think('2', 'old'), user('3', 'next'), think('4', 'first'), think('5', ''), think('6', 'second'), say('7')]
  expect(latestThinking(turn)).toEqual({ thoughts: ['first', 'second'], model: 'claude-opus-5-5', latest: true })
  expect(latestThinking([...turn, user('8', 'thanks'), say('9')])?.latest).toBe(false)
  expect(latestThinking([user('1', 'hi'), say('2')])).toBeUndefined()
})

test('fileTouches groups edits by file, newest first, and splits Codex changes', () => {
  const messages = [
    use('e1', 'Edit', { file_path: '/a.ts', old_string: 'a', new_string: 'b' }),
    use('w1', 'Write', { file_path: '/b.ts', content: 'x' }),
    use('e2', 'Edit', { file_path: '/a.ts', old_string: 'b', new_string: 'c' }),
    use('x1', 'fileChange', { changes: [{ path: '/c.ts', kind: 'add', diff: 'y' }, { path: '/b.ts', kind: 'update', diff: '@@' }] }),
    use('r1', 'Read', { file_path: '/d.ts' }),
  ]
  const touches = fileTouches(messages, results([['e2', 'String not found', true]]))
  expect(touches.map((t) => [t.path, t.calls.map((c) => c.id), t.failed])).toEqual([
    ['/b.ts', ['w1', 'x1'], 0],
    ['/c.ts', ['x1'], 0],
    ['/a.ts', ['e1', 'e2'], 1],
  ])
  expect((touches[0].calls[1].input.changes as unknown[]).length).toBe(1)
})
