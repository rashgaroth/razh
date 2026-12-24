import { expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCodexIndexer } from '../../usage/codexIndexer'
import { openDb } from '../../usage/indexer'

const usage = (input: number, cached: number, output: number) => ({ input_tokens: input, cached_input_tokens: cached, output_tokens: output })
const L = (o: object) => JSON.stringify(o)
const meta = (id: string) => L({ timestamp: '2026-11-30T10:00:00Z', type: 'session_meta', payload: { id, cwd: '/tmp/p' } })
const ctx = (model: string) => L({ timestamp: '2026-11-30T10:00:01Z', type: 'turn_context', payload: { model } })
const tc = (ordinal: number, u: object) =>
  L({ timestamp: '2026-11-30T10:00:02Z', ordinal, type: 'event_msg', payload: { type: 'token_count', info: { last_token_usage: u } } })
const rec = (ordinal: number, responseId: string, u: object) =>
  L({ timestamp: '2026-11-30T10:00:02Z', ordinal, type: 'token_usage_record', payload: { response_id: responseId, usage: u } })

test('codex rollouts: fallback events, records win, no double count, incremental', async () => {
  const root = mkdtempSync(join(tmpdir(), 'razh-codex-'))
  mkdirSync(join(root, '2026', '11'), { recursive: true })
  // Old rollout: token_count only.
  writeFileSync(join(root, '2026', '11', 'old.jsonl'), [meta('t-old'), ctx('gpt-5.4'), tc(3, usage(1000, 400, 50)), ''].join('\n'))
  // New rollout: a token_count line before its record, then the same record repeated.
  writeFileSync(
    join(root, '2026', '11', 'new.jsonl'),
    [meta('t-new'), ctx('gpt-5.5'), tc(3, usage(2000, 0, 10)), rec(4, 'resp_1', usage(2000, 0, 10)), rec(4, 'resp_1', usage(2000, 0, 10)), ''].join('\n'),
  )
  const db = openDb(':memory:')
  const ix = createCodexIndexer(db, root)
  await ix.run()

  const rows = db.query<{ session_id: string; input: number; cache_read: number; output: number; cost: number }, []>(
    "SELECT session_id, input, cache_read, output, cost FROM usage WHERE provider = 'codex' ORDER BY session_id",
  ).all()
  expect(rows.map((r) => [r.session_id, r.input, r.cache_read, r.output])).toEqual([
    ['t-new', 2000, 0, 10],
    ['t-old', 600, 400, 50],
  ])
  // gpt-5.4: 600 * 2.5 + 400 * 0.25 + 50 * 15 = 2350 per million.
  expect(rows[1].cost).toBeCloseTo(0.00235, 10)
  expect(db.query('SELECT root FROM session_root WHERE session_id = ?').get('t-old')).toEqual({ root: '/tmp/p' })

  await ix.run()
  expect(ix.progress.bytesRead).toBe(0)
})

test('codex rollouts: prompts typed in the terminal UI and the desktop app are counted, once', async () => {
  const root = mkdtempSync(join(tmpdir(), 'razh-codex-prompts-'))
  mkdirSync(join(root, '2026', '12'), { recursive: true })
  const metaOf = (id: string, payload: object) => L({ timestamp: '2026-12-01T10:00:00Z', type: 'session_meta', payload: { id, cwd: '/tmp/p', ...payload } })
  const said = (id: string, text: string) =>
    L({ timestamp: '2026-12-01T10:00:05Z', type: 'event_msg', payload: { type: 'item_completed', item: { type: 'UserMessage', id, content: [{ type: 'text', text }] } } })
  const old = (text: string) => L({ timestamp: '2026-12-01T10:00:06Z', ordinal: 7, type: 'event_msg', payload: { type: 'user_message', message: text } })
  const write = (name: string, lines: string[]) => writeFileSync(join(root, '2026', '12', name), [...lines, ''].join('\n'))
  write('tui.jsonl', [metaOf('t-tui', { originator: 'codex-tui', thread_source: 'user' }), said('m1', 'fix the flaky test'), metaOf('t-tui', { originator: 'Codex Desktop' })])
  write('desktop.jsonl', [metaOf('t-desk', { originator: 'Codex Desktop', thread_source: 'user' }), old('ship it')])
  // Item ids repeat across threads; a resumed rollout replays its own items.
  write('desktop2.jsonl', [metaOf('t-desk2', { originator: 'Codex Desktop', thread_source: 'user' }), said('m1', 'same id other thread'), said('m1', 'same id other thread')])
  write('razh.jsonl', [metaOf('t-razh', { originator: 'razh' }), said('m2', 'counted by the socket')])
  write('exec.jsonl', [metaOf('t-exec', { originator: 'codex_exec' }), said('m3', 'scripted run')])
  write('sub.jsonl', [metaOf('t-sub', { originator: 'Codex Desktop', thread_source: 'subagent' }), said('m4', 'guardian check')])

  const db = openDb(':memory:')
  const ix = createCodexIndexer(db, root)
  await ix.run()
  await ix.run()
  const rows = db.query<{ session_id: string; source: string; words: number; provider: string }, []>('SELECT session_id, source, words, provider FROM prompts ORDER BY session_id').all()
  expect(rows).toEqual([
    { session_id: 't-desk', source: 'desktop', words: 2, provider: 'codex' },
    { session_id: 't-desk2', source: 'desktop', words: 4, provider: 'codex' },
    { session_id: 't-tui', source: 'terminal', words: 4, provider: 'codex' },
  ])
})
