import { expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resetSession, slimBlock } from '../../claude/sessions'

test('resetSession moves the transcript and its subagent folder to the Trash, and refuses unknown sessions', async () => {
  const home = mkdtempSync(join(tmpdir(), 'razh-reset-'))
  const id = '11111111-2222-3333-4444-555555555555'
  const project = join(home, '.claude', 'projects', '-tmp-proj')
  mkdirSync(join(project, id), { recursive: true })
  writeFileSync(join(project, `${id}.jsonl`), '{"type":"user"}\n')
  writeFileSync(join(project, id, 'agent.jsonl'), '{}\n')
  writeFileSync(join(project, 'other.jsonl'), '{}\n')

  await resetSession(id, { home })
  expect(existsSync(join(project, `${id}.jsonl`))).toBe(false)
  expect(existsSync(join(project, id))).toBe(false)
  expect(existsSync(join(home, '.Trash', `${id}.jsonl`))).toBe(true)
  expect(existsSync(join(home, '.Trash', id, 'agent.jsonl'))).toBe(true)
  expect(existsSync(join(project, 'other.jsonl'))).toBe(true)

  await expect(resetSession(id, { home })).rejects.toThrow('Session not found.')
  rmSync(home, { recursive: true, force: true })
})

test('slimBlock keeps a pasted text document whole and a PDF as its name only', () => {
  expect(slimBlock({ type: 'document', title: 'Pasted text 1', source: { type: 'text', media_type: 'text/plain', data: 'a\nb' } })).toEqual({
    type: 'document',
    title: 'Pasted text 1',
    mediaType: 'text/plain',
    text: 'a\nb',
  })
  expect(slimBlock({ type: 'document', title: 'spec.pdf', source: { type: 'base64', media_type: 'application/pdf', data: 'AAAA' } })).toEqual({
    type: 'document',
    title: 'spec.pdf',
    mediaType: 'application/pdf',
  })
})

test('slimBlock keeps the images a tool returned as ids beside its text', () => {
  const png = Buffer.from('png bytes').toString('base64')
  const slim = slimBlock({
    type: 'tool_result',
    tool_use_id: 't1',
    content: [
      { type: 'text', text: 'Shared.' },
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: png } },
      { type: 'image', source: { type: 'base64', media_type: 'image/svg+xml', data: png } },
    ],
  })
  expect(slim.content).toBe('Shared.\n[image]\n[image]')
  expect(slim.images).toHaveLength(1)
  expect(typeof (slim.images as string[])[0]).toBe('string')
  expect(slimBlock({ type: 'tool_result', tool_use_id: 't2', content: 'plain' }).images).toBeUndefined()
})
