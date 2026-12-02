import { expect, test } from 'bun:test'
import { fileTouches, latestPlan, latestThinking, loadedSkills } from '@/features/sessions/support/fromMessages'
import type { Block, HistoryMessage } from '@/lib/types'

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

test('latestPlan follows the plan file while drafting, then the review and its outcome', () => {
  const path = '/Users/x/.claude/plans/plan.md'
  const draft = [use('w', 'Write', { file_path: path, content: '# Plan\n\nStep one' }), use('e', 'Edit', { file_path: path, old_string: 'one', new_string: 'two' })]
  expect(latestPlan(draft, results([]))).toEqual({ text: '# Plan\n\nStep two', state: 'draft', path })
  const review = [...draft, use('p', 'ExitPlanMode', { plan: '# Plan\n\nFinal', planFilePath: path })]
  expect(latestPlan(review, results([]))?.state).toBe('review')
  expect(latestPlan(review, results([['p', 'ok']]))).toEqual({ text: '# Plan\n\nFinal', state: 'approved', path })
  expect(latestPlan(review, results([['p', 'no', true]]))?.state).toBe('revising')
  expect(latestPlan([use('w', 'Write', { file_path: '/repo/notes.md', content: 'x' })], results([]))).toBeUndefined()
})

test('loadedSkills lists Skill tool calls and typed skill commands, once each', () => {
  const typed = (uuid: string, name: string): HistoryMessage => ({
    uuid,
    type: 'user',
    content: [{ type: 'text', text: `<command-message>${name}</command-message>\n<command-name>/${name}</command-name>` }],
  })
  const messages = [
    use('s1', 'Skill', { skill: 'impeccable' }),
    typed('u1', 'clear'),
    typed('u2', 'field-notes'),
    use('s2', 'Skill', { skill: 'emil-design-eng' }),
    use('s3', 'Skill', { skill: 'impeccable' }),
  ]
  expect(loadedSkills(messages, (n) => n !== 'clear')).toEqual([
    { name: 'impeccable', by: 'agent', times: 2 },
    { name: 'field-notes', by: 'you', times: 1 },
    { name: 'emil-design-eng', by: 'agent', times: 1 },
  ])
})
