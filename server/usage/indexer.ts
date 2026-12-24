import { Database } from 'bun:sqlite'
import { readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { APP_DIR } from '../core/guard'
import { PRICING_VERSION, codexCostOf, costOf } from './pricing'
import { parsePrompt, type PromptRow } from './prompts'

/**
 * Incremental usage index over Claude Code transcripts.
 *
 * Each `.jsonl` file is read from the byte offset where the last run stopped,
 * up to its last complete line, so a re-run only reads what was appended.
 * One API response is written as several lines (one per content block) that
 * repeat its usage, so rows are keyed by message id + request id.
 */

const PROJECTS = join(homedir(), '.claude', 'projects')

export function openDb(path = join(APP_DIR, 'usage.db')) {
  const db = new Database(path, { create: true })
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE IF NOT EXISTS files (path TEXT PRIMARY KEY, offset INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS usage (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      cwd TEXT,
      model TEXT NOT NULL,
      speed TEXT,
      ts INTEGER NOT NULL,
      input INTEGER NOT NULL,
      output INTEGER NOT NULL,
      cache_write_5m INTEGER NOT NULL,
      cache_write_1h INTEGER NOT NULL,
      cache_read INTEGER NOT NULL,
      cost REAL
    );
    CREATE TABLE IF NOT EXISTS session_root (session_id TEXT PRIMARY KEY, root TEXT, first_ts INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS usage_session ON usage (session_id);
    CREATE INDEX IF NOT EXISTS usage_ts ON usage (ts);
    CREATE TABLE IF NOT EXISTS prompts (
      id TEXT PRIMARY KEY, session_id TEXT NOT NULL, provider TEXT NOT NULL, source TEXT NOT NULL, ts INTEGER NOT NULL, words INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS prompts_ts ON prompts (ts);
    CREATE TABLE IF NOT EXISTS focus (ts INTEGER NOT NULL, session_id TEXT, provider TEXT, seconds INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS focus_ts ON focus (ts);
  `)
  // Phase 2 added Codex rows; older databases get the column with Claude as the default.
  const cols = db.query<{ name: string }, []>('PRAGMA table_info(usage)').all()
  if (!cols.some((c) => c.name === 'provider')) db.exec("ALTER TABLE usage ADD COLUMN provider TEXT NOT NULL DEFAULT 'claude'")
  // Prompts came after usage: read every transcript again once so their history is indexed too (usage rows are upserts).
  if (!db.query("SELECT 1 FROM meta WHERE key = 'prompts'").get()) {
    db.transaction(() => {
      db.exec('DELETE FROM files')
      db.exec("INSERT INTO meta (key, value) VALUES ('prompts', '1')")
    })()
  }
  return db
}

type Row = {
  id: string
  session_id: string
  cwd: string | null
  model: string
  speed: string | null
  ts: number
  input: number
  output: number
  cache_write_5m: number
  cache_write_1h: number
  cache_read: number
  cost: number | null
}

/** Parses one transcript line; returns a usage row for assistant API responses only. */
export function parseLine(line: string): Row | null {
  // Cheap pre-filter: most lines are user turns, tool results and metadata.
  if (!line.includes('"usage"') || !line.includes('"assistant"')) return null
  let d: any
  try {
    d = JSON.parse(line)
  } catch {
    return null
  }
  const m = d?.message
  const u = m?.usage
  if (d?.type !== 'assistant' || !u || typeof m.model !== 'string' || m.model.startsWith('<')) return null
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
  const split = u.cache_creation
  const w1h = n(split?.ephemeral_1h_input_tokens)
  const w5m = split ? n(split.ephemeral_5m_input_tokens) : n(u.cache_creation_input_tokens)
  const tokens = {
    input: n(u.input_tokens),
    output: n(u.output_tokens),
    cacheWrite5m: w5m,
    cacheWrite1h: w1h,
    cacheRead: n(u.cache_read_input_tokens),
  }
  const ts = Date.parse(d.timestamp)
  if (!d.sessionId || Number.isNaN(ts)) return null
  return {
    id: `${m.id ?? d.uuid}:${d.requestId ?? ''}`,
    session_id: d.sessionId,
    cwd: typeof d.cwd === 'string' ? d.cwd : null,
    model: m.model,
    speed: typeof u.speed === 'string' ? u.speed : null,
    ts,
    input: tokens.input,
    output: tokens.output,
    cache_write_5m: tokens.cacheWrite5m,
    cache_write_1h: tokens.cacheWrite1h,
    cache_read: tokens.cacheRead,
    cost: costOf(m.model, tokens, u.speed),
  }
}

/** A row as `$name` bindings for a named-parameter statement. */
const named = (row: object) => Object.fromEntries(Object.entries(row).map(([k, v]) => [`$${k}`, v])) as never

async function listJsonl(dir: string): Promise<string[]> {
  try {
    const entries = await readdir(dir, { recursive: true, withFileTypes: true })
    return entries.filter((e) => e.isFile() && e.name.endsWith('.jsonl')).map((e) => join(e.parentPath, e.name))
  } catch {
    return []
  }
}

export type IndexProgress = { running: boolean; filesDone: number; filesTotal: number; bytesRead: number; lastRun?: number }

export function createIndexer(db = openDb(), root = PROJECTS) {
  const progress: IndexProgress = { running: false, filesDone: 0, filesTotal: 0, bytesRead: 0 }

  const getOffset = db.query<{ offset: number }, [string]>('SELECT offset FROM files WHERE path = ?')
  const setOffset = db.query('INSERT INTO files (path, offset) VALUES (?, ?) ON CONFLICT(path) DO UPDATE SET offset = excluded.offset')
  const upsert = db.query(`
    INSERT INTO usage (id, session_id, cwd, model, speed, ts, input, output, cache_write_5m, cache_write_1h, cache_read, cost)
    VALUES ($id, $session_id, $cwd, $model, $speed, $ts, $input, $output, $cache_write_5m, $cache_write_1h, $cache_read, $cost)
    ON CONFLICT(id) DO UPDATE SET
      output = max(usage.output, excluded.output),
      cost = CASE WHEN excluded.output > usage.output THEN excluded.cost ELSE usage.cost END
  `)
  // Keeps the folder of each session's earliest response: the folder it was started in.
  const setRoot = db.query(`
    INSERT INTO session_root (session_id, root, first_ts) VALUES (?, ?, ?)
    ON CONFLICT(session_id) DO UPDATE SET root = excluded.root, first_ts = excluded.first_ts
    WHERE excluded.first_ts < session_root.first_ts
  `)
  const addPrompt = db.query(`INSERT OR IGNORE INTO prompts (id, session_id, provider, source, ts, words)
    VALUES ($id, $session_id, $provider, $source, $ts, $words)`)
  const writeBatch = db.transaction((rows: Row[], prompts: PromptRow[], path: string, offset: number) => {
    for (const r of rows) {
      upsert.run(named(r))
      setRoot.run(r.session_id, r.cwd, r.ts)
    }
    for (const p of prompts) addPrompt.run(named(p))
    setOffset.run(path, offset)
  })

  db.exec(`INSERT OR IGNORE INTO session_root (session_id, root, first_ts)
    SELECT session_id, cwd, ts FROM (
      SELECT session_id, cwd, ts, row_number() OVER (PARTITION BY session_id ORDER BY ts) AS n FROM usage
    ) WHERE n = 1`)

  /** Recomputes stored costs when the price table changed since they were written. */
  function repriceIfNeeded() {
    const row = db.query<{ value: string }, []>("SELECT value FROM meta WHERE key = 'pricing'").get()
    if (row?.value === PRICING_VERSION) return
    const all = db.query<Row & { provider: string }, []>('SELECT * FROM usage').all()
    const update = db.query('UPDATE usage SET cost = ? WHERE id = ?')
    db.transaction(() => {
      for (const r of all) {
        const cost =
          r.provider === 'codex'
            ? // Codex rows store uncached input; the price function wants the total.
              codexCostOf(r.model, { inputTokens: r.input + r.cache_read, cachedInputTokens: r.cache_read, outputTokens: r.output })
            : costOf(
                r.model,
                { input: r.input, output: r.output, cacheWrite5m: r.cache_write_5m, cacheWrite1h: r.cache_write_1h, cacheRead: r.cache_read },
                r.speed ?? undefined,
              )
        update.run(cost, r.id)
      }
      db.query("INSERT INTO meta (key, value) VALUES ('pricing', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(
        PRICING_VERSION,
      )
    })()
  }

  async function indexFile(path: string) {
    const size = (await stat(path)).size
    let offset = getOffset.get(path)?.offset ?? 0
    if (size < offset) offset = 0 // File was rewritten; start over (rows are idempotent).
    if (size === offset) return
    const bytes = new Uint8Array(await Bun.file(path).slice(offset, size).arrayBuffer())
    const end = bytes.lastIndexOf(0x0a)
    if (end < 0) return // No complete line yet.
    const text = new TextDecoder().decode(bytes.subarray(0, end))
    const rows: Row[] = []
    const prompts: PromptRow[] = []
    for (const line of text.split('\n')) {
      const row = parseLine(line)
      if (row) rows.push(row)
      const prompt = row ? null : parsePrompt(line)
      if (prompt) prompts.push(prompt)
    }
    writeBatch(rows, prompts, path, offset + end + 1)
    progress.bytesRead += end + 1
  }

  let current: Promise<void> | null = null

  /** Runs one incremental pass; concurrent callers share the same pass. */
  function run() {
    current ??= (async () => {
      progress.running = true
      progress.bytesRead = 0
      try {
        repriceIfNeeded()
        const files = await listJsonl(root)
        progress.filesTotal = files.length
        progress.filesDone = 0
        for (const f of files) {
          try {
            await indexFile(f)
          } catch (err) {
            console.error('usage index:', f, err)
          }
          progress.filesDone++
        }
        progress.lastRun = Date.now()
      } finally {
        progress.running = false
        current = null
      }
    })()
    return current
  }

  return { run, progress, db }
}
