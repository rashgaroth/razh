import type { Database } from 'bun:sqlite'
import { readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { codexCostOf } from './pricing'
import { countWords, type PromptSource } from './prompts'

/**
 * Incremental usage index over Codex rollouts (`~/.codex/sessions/**\/*.jsonl`)
 * into the shared `usage` table with provider = 'codex'.
 *
 * Newer rollouts write one `token_usage_record` per response (keyed by
 * response id). Older ones only have `event_msg/token_count` with
 * `last_token_usage`; those are used until a file shows real records, after
 * which its token_count rows are dropped so nothing is counted twice.
 * Thread id, cwd and the current model come from earlier lines of the same
 * file, so they are kept per file between passes.
 *
 * Prompts typed in the Codex terminal UI or the Codex desktop app go to the
 * `prompts` table. Threads RAZH drives are counted by the socket instead, and
 * `codex exec` runs and subagent threads are not a person typing.
 */

const ROOT = join(homedir(), '.codex', 'sessions')

type FileState = {
  path: string
  offset: number
  thread_id: string | null
  cwd: string | null
  model: string | null
  has_records: number
  /** Where this rollout's prompts were typed, from its first `session_meta`; 'none' when they are not counted. */
  prompt_source: PromptSource | 'none' | null
}

/** Where a rollout's prompts were typed, from its `session_meta` payload. */
export function codexSource(meta: { originator?: unknown; thread_source?: unknown }): PromptSource | 'none' {
  if (meta.thread_source === 'subagent') return 'none'
  // `codex_cli_rs` is the terminal UI's name in older releases.
  if (meta.originator === 'codex-tui' || meta.originator === 'codex_cli_rs') return 'terminal'
  if (meta.originator === 'Codex Desktop') return 'desktop'
  return 'none'
}

/** The text of a prompt event: `item_completed` with a UserMessage item, or the older `user_message`. */
function promptOf(p: any): { id?: string; text: string } | null {
  if (p.type === 'item_completed' && p.item?.type === 'UserMessage' && Array.isArray(p.item.content)) {
    const text = p.item.content.filter((c: any) => c?.type === 'text' && typeof c.text === 'string').map((c: any) => c.text).join('\n')
    return { id: typeof p.item.id === 'string' ? p.item.id : undefined, text }
  }
  if (p.type === 'user_message' && typeof p.message === 'string') return { text: p.message }
  return null
}

const fresh = (path: string): FileState => ({ path, offset: 0, thread_id: null, cwd: null, model: null, has_records: 0, prompt_source: null })

export function createCodexIndexer(db: Database, root = ROOT) {
  db.exec(`CREATE TABLE IF NOT EXISTS codex_files (
    path TEXT PRIMARY KEY, offset INTEGER NOT NULL, thread_id TEXT, cwd TEXT, model TEXT, has_records INTEGER NOT NULL DEFAULT 0
  )`)
  const cols = db.query<{ name: string }, []>('PRAGMA table_info(codex_files)').all()
  if (!cols.some((c) => c.name === 'prompt_source')) db.exec('ALTER TABLE codex_files ADD COLUMN prompt_source TEXT')
  // Prompts came after usage: read every rollout again once so their history is indexed too (usage rows are insert-or-ignore).
  if (!db.query("SELECT 1 FROM meta WHERE key = 'codex-prompts'").get()) {
    db.transaction(() => {
      db.exec('DELETE FROM codex_files')
      db.exec("INSERT INTO meta (key, value) VALUES ('codex-prompts', '1')")
    })()
  }
  const getFile = db.query<FileState, [string]>('SELECT * FROM codex_files WHERE path = ?')
  const saveFile = db.query(`INSERT INTO codex_files (path, offset, thread_id, cwd, model, has_records, prompt_source)
    VALUES ($path, $offset, $thread_id, $cwd, $model, $has_records, $prompt_source)
    ON CONFLICT(path) DO UPDATE SET offset = excluded.offset, thread_id = excluded.thread_id, cwd = excluded.cwd, model = excluded.model,
      has_records = excluded.has_records, prompt_source = excluded.prompt_source`)
  const addPrompt = db.query("INSERT OR IGNORE INTO prompts (id, session_id, provider, source, ts, words) VALUES (?, ?, 'codex', ?, ?, ?)")
  const insert = db.query(`INSERT OR IGNORE INTO usage (id, session_id, cwd, model, speed, ts, input, output, cache_write_5m, cache_write_1h, cache_read, cost, provider)
    VALUES (?, ?, ?, ?, NULL, ?, ?, ?, 0, 0, ?, ?, 'codex')`)
  const dropFallback = db.query("DELETE FROM usage WHERE provider = 'codex' AND id LIKE ?")
  const setRoot = db.query(`INSERT INTO session_root (session_id, root, first_ts) VALUES (?, ?, ?)
    ON CONFLICT(session_id) DO UPDATE SET root = excluded.root, first_ts = excluded.first_ts WHERE excluded.first_ts < session_root.first_ts`)

  const progress = { bytesRead: 0, lastRun: 0 }

  function add(f: FileState, id: string, ts: number, u: any) {
    if (!f.thread_id || !f.model || Number.isNaN(ts)) return
    const input = Number(u.input_tokens) || 0
    const cached = Math.min(Number(u.cached_input_tokens) || 0, input)
    const output = Number(u.output_tokens) || 0
    if (!input && !output) return
    const cost = codexCostOf(f.model, { inputTokens: input, cachedInputTokens: cached, outputTokens: output })
    // Stored like Claude rows: `input` is uncached input, `cache_read` the cached part.
    insert.run(id, f.thread_id, f.cwd, f.model, ts, input - cached, output, cached, cost)
    setRoot.run(f.thread_id, f.cwd, ts)
  }

  const indexFile = db.transaction((f: FileState, text: string) => {
    for (const line of text.split('\n')) {
      if (!line) continue
      let d: any
      try {
        d = JSON.parse(line)
      } catch {
        continue
      }
      const p = d.payload ?? {}
      const ts = Date.parse(d.timestamp)
      if (d.type === 'session_meta') {
        f.thread_id = p.id ?? f.thread_id
        f.cwd = p.cwd ?? f.cwd
        // A resumed or forked rollout repeats metadata; the first one says who started it.
        f.prompt_source ??= codexSource(p)
      } else if (d.type === 'event_msg' && f.prompt_source && f.prompt_source !== 'none' && f.thread_id && !Number.isNaN(ts) && promptOf(p)) {
        const prompt = promptOf(p)!
        const words = countWords(prompt.text)
        // Item ids count up within a thread (`item-1`), so the thread is part of the key.
        if (words) addPrompt.run(`cx:${f.thread_id}:${prompt.id ?? d.ordinal ?? ts}`, f.thread_id, f.prompt_source, ts, words)
      } else if (d.type === 'turn_context' && typeof p.model === 'string') {
        f.model = p.model
      } else if (d.type === 'token_usage_record' && p.usage) {
        if (!f.has_records && f.thread_id) dropFallback.run(`tc:${f.thread_id}:%`)
        f.has_records = 1
        add(f, `rec:${p.response_id ?? `${f.thread_id}:${d.ordinal}`}`, ts, p.usage)
      } else if (d.type === 'event_msg' && p.type === 'token_count' && !f.has_records && p.info?.last_token_usage) {
        add(f, `tc:${f.thread_id}:${d.ordinal ?? ts}`, ts, p.info.last_token_usage)
      }
    }
    saveFile.run({
      $path: f.path,
      $offset: f.offset,
      $thread_id: f.thread_id,
      $cwd: f.cwd,
      $model: f.model,
      $has_records: f.has_records,
      $prompt_source: f.prompt_source,
    })
  })

  async function run() {
    progress.bytesRead = 0
    let files: string[] = []
    try {
      const entries = await readdir(root, { recursive: true, withFileTypes: true })
      files = entries.filter((e) => e.isFile() && e.name.endsWith('.jsonl')).map((e) => join(e.parentPath, e.name))
    } catch {
      return // No Codex on this Mac.
    }
    for (const path of files) {
      try {
        const size = (await stat(path)).size
        let f = getFile.get(path) ?? fresh(path)
        if (size < f.offset) f = fresh(path)
        if (size === f.offset) continue
        const bytes = new Uint8Array(await Bun.file(path).slice(f.offset, size).arrayBuffer())
        const end = bytes.lastIndexOf(0x0a)
        if (end < 0) continue
        const text = new TextDecoder().decode(bytes.subarray(0, end))
        f = { ...f, offset: f.offset + end + 1 }
        indexFile(f, text)
        progress.bytesRead += end + 1
      } catch (err) {
        console.error('codex usage index:', path, err)
      }
    }
    progress.lastRun = Date.now()
  }

  return { run, progress }
}
