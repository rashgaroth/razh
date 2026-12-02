import { expect, test } from 'bun:test'
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createIndexer, openDb } from '../../usage/indexer'
import { costOf } from '../../usage/pricing'

const line = (id: string, req: string, output: number, extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    type: 'assistant',
    sessionId: 'sess-1',
    cwd: '/tmp/proj',
    requestId: req,
    timestamp: '2026-11-30T10:00:00.000Z',
    message: {
      id,
      model: 'claude-opus-5-5',
      usage: {
        input_tokens: 10,
        output_tokens: output,
        cache_read_input_tokens: 1000,
        cache_creation_input_tokens: 200,
        cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 200 },
      },
    },
    ...extra,
  })

test('pricing: Opus 5.5 with a 1h cache write', () => {
  // 10*4 + 50*20 + 200*8 + 1000*0.2 = 2840 per million
  expect(costOf('claude-opus-5-5', { input: 10, output: 50, cacheWrite5m: 0, cacheWrite1h: 200, cacheRead: 1000 })).toBeCloseTo(0.00284, 10)
  expect(costOf('claude-unknown-1', { input: 1, output: 1, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0 })).toBeNull()
})

test('indexer dedupes repeated usage lines, skips partial lines, and resumes from its offset', async () => {
  const root = mkdtempSync(join(tmpdir(), 'razh-usage-'))
  const dir = join(root, 'proj', 'sess-1', 'subagents')
  mkdirSync(dir, { recursive: true })
  const main = join(root, 'proj', 'sess-1.jsonl')
  // One response written as two lines (second has the final output count), a user line, a partial line.
  writeFileSync(main, [line('msg_a', 'req_a', 20), line('msg_a', 'req_a', 50), '{"type":"user"}', ''].join('\n') + line('msg_b', 'req_b', 5).slice(0, 40))
  writeFileSync(join(dir, 'agent-x.jsonl'), line('msg_c', 'req_c', 7, { isSidechain: true }) + '\n')

  const indexer = createIndexer(openDb(':memory:'), root)
  await indexer.run()
  const rows = indexer.db.query<{ id: string; output: number }, []>('SELECT id, output FROM usage ORDER BY id').all()
  expect(rows).toEqual([
    { id: 'msg_a:req_a', output: 50 },
    { id: 'msg_c:req_c', output: 7 },
  ])

  await indexer.run()
  expect(indexer.progress.bytesRead).toBe(0)

  // Completing the partial line makes it count on the next pass.
  writeFileSync(main, [line('msg_a', 'req_a', 20), line('msg_a', 'req_a', 50), '{"type":"user"}', line('msg_b', 'req_b', 5), ''].join('\n'))
  appendFileSync(main, '')
  await indexer.run()
  const total = indexer.db.query<{ n: number; out: number }, []>('SELECT count(*) n, sum(output) out FROM usage').get()
  expect(total).toEqual({ n: 3, out: 62 })
})

test('session root is the folder of the earliest response, whatever order files are read in', async () => {
  const root = mkdtempSync(join(tmpdir(), 'razh-root-'))
  mkdirSync(join(root, 'p', 's'), { recursive: true })
  const later = JSON.parse(line('m2', 'r2', 1))
  later.cwd = '/tmp/proj/node_modules/x'
  later.timestamp = '2026-11-30T11:00:00.000Z'
  // The subagent file (read second) holds the earliest response.
  writeFileSync(join(root, 'p', 'a.jsonl'), JSON.stringify(later) + '\n')
  writeFileSync(join(root, 'p', 's', 'b.jsonl'), line('m1', 'r1', 1) + '\n')
  const ix = createIndexer(openDb(':memory:'), root)
  await ix.run()
  expect(ix.db.query('SELECT root FROM session_root').all()).toEqual([{ root: '/tmp/proj' }])
})
