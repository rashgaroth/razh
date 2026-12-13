import { expect, test } from 'bun:test'
import { chatLines } from '@/features/workspaces/chat/lines'
import type { HistoryMessage } from '@/lib/types'

const user = (uuid: string, content: HistoryMessage['content']): HistoryMessage => ({ uuid, type: 'user', content })
const assistant = (uuid: string, content: HistoryMessage['content']): HistoryMessage => ({ uuid, type: 'assistant', content })

test('the messenger shows what was said and shared, never the tools, their output or thinking', () => {
  const lines = chatLines([
    user('u1', [
      { type: 'text', text: 'Fix the RSVP link [Image #1]' },
      { type: 'image', id: 'img-1' },
    ]),
    assistant('a1', [
      { type: 'thinking', thinking: 'Let me look.' },
      { type: 'text', text: 'On it.' },
      { type: 'tool_use', id: 't1', name: 'Grep', input: { pattern: 'rsvp' } },
    ]),
    user('r1', [{ type: 'tool_result', tool_use_id: 't1', is_error: false, content: 'src/rsvp.ts:12' }]),
    assistant('a2', [
      { type: 'text', text: 'Fullstack is fixing it.' },
      { type: 'tool_use', id: 't2', name: 'mcp__team__share_image', input: { path: 'shot.png' } },
    ]),
    user('r2', [{ type: 'tool_result', tool_use_id: 't2', is_error: false, content: '[image]', images: ['shot'] }]),
    { uuid: 's1', type: 'system', content: [{ type: 'text', text: 'compacted' }] },
    user('u2', [{ type: 'text', text: '<command-name>/review</command-name><command-args>PR 4</command-args>' }]),
    user('u3', [{ type: 'text', text: '<local-command-stdout>ok</local-command-stdout>' }]),
  ])
  expect(lines).toEqual([
    { kind: 'me', id: 'u1', text: 'Fix the RSVP link', images: [{ id: 'img-1', url: undefined, name: 'Image 1' }], documents: [] },
    { kind: 'agent', id: 'a1:1', text: 'On it.', images: [], first: true },
    { kind: 'agent', id: 'a2:0', text: 'Fullstack is fixing it.', images: [], first: false },
    { kind: 'agent', id: 'r2', text: '', images: [{ id: 'shot', name: 'Image 1' }], first: false },
    { kind: 'me', id: 'u2', text: '/review PR 4', images: [], documents: [] },
  ])
})

test('an automatic task update reads as a line of its own, and the next reply starts a new run', () => {
  const lines = chatLines([
    user('u1', [
      {
        type: 'text',
        text: '<team-update task="t-1" agent="Code reviewer" status="review">Review PR 4</team-update>\nThis is an automatic update, not a message from Dwi.',
      },
    ]),
    assistant('a1', [{ type: 'text', text: 'The review is in: two small fixes.' }]),
    user('u2', [{ type: 'text', text: '<team-update not really' }]),
  ])
  expect(lines[0]).toEqual({ kind: 'update', id: 'u1', agent: 'Code reviewer', status: 'review', title: 'Review PR 4' })
  expect(lines[1]).toMatchObject({ kind: 'agent', first: true })
  expect(lines[2]).toMatchObject({ kind: 'me', text: '<team-update not really' })
})
