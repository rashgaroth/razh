import { expect, test } from 'bun:test'
import { appendFileSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createContextScanner, OUTPUT_PATH } from '../../claude/context'

const SESSION = '11111111-2222-3333-4444-555555555555'
const out = (task: string) => `/private/tmp/claude-502/-Users-x/${SESSION}/tasks/${task}.output`

const bash = (id: string, command: string, ts: string) =>
  JSON.stringify({
    type: 'assistant',
    timestamp: ts,
    message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command, description: `run ${command}`, run_in_background: true } }] },
  })
const launched = (id: string, task: string) =>
  JSON.stringify({
    type: 'user',
    message: {
      content: [
        { type: 'tool_result', tool_use_id: id, content: `Command running in background with ID: ${task}. Output is being written to: ${out(task)}. You will be notified.` },
      ],
    },
  })
const notice = (task: string, status: string) =>
  JSON.stringify({
    type: 'queue-operation',
    operation: 'enqueue',
    content: `<task-notification>\n<task-id>${task}</task-id>\n<status>${status}</status>\n<summary>Background command "x" ${status}</summary>\n</task-notification>`,
  })
const stop = (task: string) =>
  JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'stop1', name: 'TaskStop', input: { task_id: task } }] } })

test('tracks launches, notices and stops, reading only appended bytes', async () => {
  const root = mkdtempSync(join(tmpdir(), 'shells-'))
  mkdirSync(join(root, '-proj'))
  const file = join(root, '-proj', `${SESSION}.jsonl`)
  writeFileSync(
    file,
    [
      bash('t1', 'bun run start', '2026-12-01T01:00:00Z'),
      launched('t1', 'aaa111'),
      bash('t2', 'bun test --watch', '2026-12-01T01:05:00Z'),
      launched('t2', 'bbb222'),
      bash('t3', 'sleep 9', '2026-12-01T01:06:00Z'),
      JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't3', content: 'Permission denied', is_error: true }] } }),
      notice('aaa111', 'failed'),
      // Request blobs replay old history; they must not revive or reorder anything.
      JSON.stringify({ type: 'api-request-blob', message: JSON.parse(bash('t1', 'bun run start', '2026-12-01T01:00:00Z')).message }),
      '',
    ].join('\n'),
  )
  const scanner = createContextScanner(root)

  const first = await scanner.list(SESSION, true)
  expect(first.read).toBeGreaterThan(0)
  expect(first.shells.map((s) => [s.taskId, s.status])).toEqual([
    ['bbb222', 'running'],
    ['aaa111', 'failed'],
  ])
  expect(first.shells[1].summary).toContain('failed')

  // Nothing new: nothing read.
  expect((await scanner.list(SESSION, true)).read).toBe(0)

  // A half-written line waits for its newline.
  appendFileSync(file, stop('bbb222'))
  expect((await scanner.list(SESSION, true)).shells[0].status).toBe('running')
  appendFileSync(file, '\n')
  expect((await scanner.list(SESSION, true)).shells[0].status).toBe('stopped')
})

test('a session that is no longer live has no running shells', async () => {
  const root = mkdtempSync(join(tmpdir(), 'shells-'))
  mkdirSync(join(root, '-proj'))
  writeFileSync(join(root, '-proj', `${SESSION}.jsonl`), `${bash('t1', 'bun dev', '2026-12-01T01:00:00Z')}\n${launched('t1', 'ccc333')}\n`)
  const { shells } = await createContextScanner(root).list(SESSION, false)
  expect(shells[0]).toMatchObject({ status: 'stopped', summary: 'Ended with its session' })
})

test('lists running foreground commands from the task folder, skipping background shells and links', async () => {
  const root = mkdtempSync(join(tmpdir(), 'shells-'))
  const tasksRoot = mkdtempSync(join(tmpdir(), 'tasks-'))
  mkdirSync(join(root, '-proj'))
  writeFileSync(join(root, '-proj', `${SESSION}.jsonl`), `${bash('t1', 'bun dev', '2026-12-01T01:00:00Z')}\n${launched('t1', 'bg1')}\n`)
  const tasks = join(tasksRoot, '-proj', SESSION, 'tasks')
  mkdirSync(tasks, { recursive: true })
  writeFileSync(join(tasks, 'bg1.output'), 'server up\n')
  writeFileSync(join(tasks, 'fg1.output'), 'compiling\n')
  writeFileSync(join(tasks, 'notes.txt'), 'x')
  symlinkSync(join(root, '-proj', `${SESSION}.jsonl`), join(tasks, 'agent1.output'))

  const scanner = createContextScanner(root, tasksRoot)
  const live = await scanner.list(SESSION, true)
  expect(live.foreground.map((f) => [f.taskId, f.outputTail])).toEqual([['fg1', 'compiling\n']])
  // A session that is not running has nothing in the foreground.
  expect((await scanner.list(SESSION, false)).foreground).toEqual([])
})

test('unknown sessions list nothing; only CLI task files are readable', async () => {
  expect((await createContextScanner(mkdtempSync(join(tmpdir(), 'shells-'))).list(SESSION, true)).shells).toEqual([])
  expect(OUTPUT_PATH.test(out('abc123'))).toBe(true)
  expect(OUTPUT_PATH.test('/etc/passwd')).toBe(false)
  expect(OUTPUT_PATH.test(`/private/tmp/claude-502/x/${SESSION}/tasks/../../../../etc/passwd`)).toBe(false)
})

test('collects published artifacts, skipping templates, reads and failures', async () => {
  const root = mkdtempSync(join(tmpdir(), 'shells-'))
  mkdirSync(join(root, '-proj'))
  const call = (id: string, input: Record<string, unknown>) =>
    JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'Artifact', input }] } })
  const result = (id: string, content: string, is_error = false) =>
    JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error }] } })
  writeFileSync(
    join(root, '-proj', `${SESSION}.jsonl`),
    [
      call('q', { action: 'quickstart' }),
      result('q', 'type_url: https://claude.ai/artifact/TYPE1'),
      call('c', { action: 'publish', type_url: 'https://claude.ai/artifact/TYPE1', title: 'Deck' }),
      result('c', 'Created a new Artifact at https://claude.ai/artifact/AAA from the Artifact type https://claude.ai/artifact/TYPE1'),
      call('p', { file_path: '/tmp/report.html' }),
      result('p', 'Published /tmp/report.html at https://claude.ai/code/artifact/b0b-1'),
      call('r', { action: 'read', url: 'https://claude.ai/artifact/ZZZ' }),
      result('r', 'Files from https://claude.ai/artifact/ZZZ'),
      call('x', { file_path: '/tmp/broken.html' }),
      result('x', 'Publish failed for https://claude.ai/artifact/BAD', true),
      call('u', { url: 'https://claude.ai/artifact/AAA', file_path: '/tmp/deck.json' }),
      result('u', 'Published /tmp/deck.json at https://claude.ai/artifact/AAA'),
      '',
    ].join('\n'),
  )
  const { artifacts } = await createContextScanner(root).list(SESSION, false)
  expect(artifacts).toEqual([
    { url: 'https://claude.ai/artifact/AAA', title: 'Deck' },
    { url: 'https://claude.ai/code/artifact/b0b-1', title: 'report.html' },
  ])
})

test('tracks the context size from the latest main-chain reply and compactions', async () => {
  const root = mkdtempSync(join(tmpdir(), 'shells-'))
  mkdirSync(join(root, '-proj'))
  const reply = (usage: Record<string, number>, extra: Record<string, unknown> = {}) =>
    JSON.stringify({ type: 'assistant', ...extra, message: { model: 'claude-opus-5-5', usage, content: [] } })
  const file = join(root, '-proj', `${SESSION}.jsonl`)
  writeFileSync(
    file,
    [
      reply({ input_tokens: 10, cache_creation_input_tokens: 1000, cache_read_input_tokens: 50_000, output_tokens: 200 }),
      reply({ input_tokens: 5, cache_read_input_tokens: 999_999, output_tokens: 1 }, { isSidechain: true }),
      '',
    ].join('\n'),
  )
  const scanner = createContextScanner(root)
  expect((await scanner.list(SESSION, false)).usage).toEqual({ used: 51_210, model: 'claude-opus-5-5' })
  appendFileSync(file, `${JSON.stringify({ type: 'system', subtype: 'compact_boundary', compactMetadata: { preTokens: 51_210, postTokens: 9_000 } })}\n`)
  expect((await scanner.list(SESSION, false)).usage).toEqual({ used: 9_000, model: 'claude-opus-5-5', compacted: true })
})
