import { afterAll, beforeAll, expect, mock, test } from 'bun:test'
import * as sdk from '@anthropic-ai/claude-agent-sdk'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// The CLI is replaced so each run's options can be read; its stream ends at once, like a CLI that has exited.
const started: Record<string, any>[] = []
mock.module('@anthropic-ai/claude-agent-sdk', () => ({
  ...sdk,
  query: ({ options }: { options: Record<string, any> }) => {
    started.push(options)
    return { close() {}, [Symbol.asyncIterator]: () => ({ next: () => Promise.resolve({ done: true, value: undefined }) }) }
  },
}))
const { createRunner } = await import('../../claude/runner')

const ID = '9c069427-dc64-4d0b-8043-c3f25414ffef'
const FOLDER = '/work/mager-ai'

// Transcripts are read by the SDK's own lookup, pointed at a temp folder instead of ~/.claude.
let config = ''
let project = ''
const saved = process.env.CLAUDE_CONFIG_DIR
beforeAll(() => {
  config = mkdtempSync(join(tmpdir(), 'razh-claude-'))
  project = join(config, 'projects', '-work-mager-ai')
  mkdirSync(project, { recursive: true })
  process.env.CLAUDE_CONFIG_DIR = config
})
afterAll(() => {
  process.env.CLAUDE_CONFIG_DIR = saved
  rmSync(config, { recursive: true, force: true })
})

const transcript = (...lines: object[]) => writeFileSync(join(project, `${ID}.jsonl`), lines.map((l) => JSON.stringify(l)).join('\n') + '\n')
/** What a stopped CLI writes after Reset moved the transcript away: its background tasks' closing notices, and nothing else. */
const closingNotices = () =>
  transcript(
    { type: 'queue-operation', operation: 'enqueue', timestamp: '2026-12-17T10:07:22.399Z', sessionId: ID, content: '<task-notification><status>killed</status></task-notification>' },
    { type: 'queue-operation', operation: 'dequeue', timestamp: '2026-12-17T10:07:22.526Z', sessionId: ID },
  )
/** Lets a run whose stream has ended leave the runner, as it does once its CLI exits. */
const settle = () => new Promise((r) => setTimeout(r, 10))
const runner = () => createRunner(() => {}, join(config, `modes-${crypto.randomUUID()}.json`))

test('a reset session holding only its old run’s closing notices starts afresh in its folder when sent to without newSession', async () => {
  const r = runner()
  // The session's first message named its folder.
  await r.send(ID, 'first', { newSession: { cwd: FOLDER, permissionMode: 'default' } })
  await settle()

  // Reset trashed the transcript; the stopped CLI then wrote its notices under the same id. The tab has no newSession left to send.
  closingNotices()
  started.length = 0
  await r.send(ID, 'a long prompt')
  expect(started).toHaveLength(1)
  expect(started[0]).toMatchObject({ cwd: FOLDER, sessionId: ID })
  expect(started[0].resume).toBeUndefined()
})

test('after a restart only Reset or the browser can name the folder; with neither the session is not found', async () => {
  closingNotices()
  await expect(runner().send(ID, 'hello')).rejects.toThrow('Session not found.')

  const r = runner()
  r.knowFolder(ID, FOLDER)
  started.length = 0
  await r.send(ID, 'hello')
  expect(started[0]).toMatchObject({ cwd: FOLDER, sessionId: ID })
})

test('a send naming a new session resumes once the transcript holds a conversation, in the transcript’s folder', async () => {
  transcript({
    type: 'user',
    uuid: 'u1',
    parentUuid: null,
    sessionId: ID,
    cwd: FOLDER,
    timestamp: '2026-12-17T10:08:00.000Z',
    message: { role: 'user', content: 'first' },
  })
  started.length = 0
  await runner().send(ID, 'second', { newSession: { cwd: '/elsewhere', permissionMode: 'default' } })
  expect(started[0]).toMatchObject({ cwd: FOLDER, resume: ID })
  expect(started[0].sessionId).toBeUndefined()
})
