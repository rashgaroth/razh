import { expect, test } from 'bun:test'
import { openDb } from '../../usage/indexer'
import { usageReport } from '../../usage/report'
import { createWork, workReport } from '../../usage/work'

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'

function setup() {
  const db = openDb(':memory:')
  const now = Date.now()
  db.query('INSERT INTO session_root (session_id, root, first_ts) VALUES (?, ?, ?), (?, ?, ?)').run(A, '/p/alpha', now - 2000, B, '/p/beta', now - 1000)
  db.query(`INSERT INTO usage (id, session_id, cwd, model, ts, input, output, cache_write_5m, cache_write_1h, cache_read, cost, provider)
    VALUES ('r1', ?, '/p/alpha', 'claude-opus-5-5', ?, 1, 1, 0, 0, 0, 1.5, 'claude'), ('r2', ?, '/p/beta', 'claude-opus-5-5', ?, 1, 1, 0, 0, 0, 2, 'claude')`).run(A, now, B, now)
  return { db, work: createWork(db), now }
}

test('RAZH prompts, transcript prompts and focus time add up per day and source', () => {
  const { db, work, now } = setup()
  work.recordPrompt(A, 'claude', 'add a test for the parser')
  db.query("INSERT INTO prompts (id, session_id, provider, source, ts, words) VALUES ('t1', ?, 'claude', 'phone', ?, 4)").run(B, now)
  work.recordFocus([
    { sessionId: A, provider: 'claude', seconds: 60 },
    { sessionId: null, seconds: 30 },
  ])

  const r = workReport(db, { days: 7 })
  expect(r.totals).toEqual({ focus: 90, prompts: 2, words: 10, razh: 1, phone: 1, terminal: 0, desktop: 0 })
  expect(r.daily).toHaveLength(1)
  expect(r.daily[0]).toMatchObject({ focus: 90, prompts: 2, words: 10, razh: 1 })
  expect(r.byProject.find((p) => p.cwd === '/p/alpha')).toEqual({ cwd: '/p/alpha', focus: 60, prompts: 1, words: 6 })
  expect(r.byProject.find((p) => p.cwd === null)).toEqual({ cwd: null, focus: 30, prompts: 0, words: 0 })
  expect(r.projects).toEqual(['/p/beta', '/p/alpha'])
  expect(r.firstTracked).not.toBeNull()
})

test('a project filter narrows work and spend alike; pages without a session drop out', () => {
  const { db, work } = setup()
  work.recordPrompt(A, 'claude', 'one two')
  work.recordPrompt(B, 'codex', 'three')
  work.recordFocus([{ sessionId: null, seconds: 30 }, { sessionId: B, seconds: 15 }])

  const beta = workReport(db, { days: 7, project: '/p/beta' })
  expect(beta.totals).toMatchObject({ focus: 15, prompts: 1, words: 1 })
  expect(workReport(db, { days: 7, provider: 'claude' }).totals.prompts).toBe(1)
  expect(usageReport(db, { days: 7, project: '/p/alpha' }).totals.cost).toBe(1.5)
  expect(usageReport(db, { days: 7 }).totals.cost).toBe(3.5)
})
