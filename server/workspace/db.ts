import { Database } from 'bun:sqlite'
import { join } from 'node:path'
import { APP_DIR } from '../core/guard'

/**
 * The workspace database: workspaces, their agents, notes and tasks, and the
 * inbox. One SQLite file so the inbox can grow without rewriting a JSON file
 * on every message. Tests pass `:memory:`.
 */

/** Opens (and creates) the database with every table the workspace domains use. */
export function openWorkspaceDb(path = join(APP_DIR, 'workspace.db')) {
  const db = new Database(path, { create: true })
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS workspaces (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      folders TEXT NOT NULL,
      groups_json TEXT NOT NULL DEFAULT '[]',
      auto_run INTEGER NOT NULL DEFAULT 0,
      guide_state TEXT NOT NULL DEFAULT 'none',
      guide_error TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS agents (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      role TEXT NOT NULL,
      prompt TEXT NOT NULL,
      tools TEXT NOT NULL,
      folders TEXT NOT NULL,
      model TEXT,
      daily_tokens INTEGER NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS items (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      assignee TEXT,
      status TEXT NOT NULL,
      origin TEXT NOT NULL DEFAULT 'manual',
      reports INTEGER NOT NULL DEFAULT 1,
      sources TEXT NOT NULL DEFAULT '[]',
      session_id TEXT,
      cost_usd REAL,
      tokens INTEGER,
      error TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      finished_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS items_ws ON items (workspace_id, kind, status);
    CREATE INDEX IF NOT EXISTS items_session ON items (session_id);
    CREATE TABLE IF NOT EXISTS inbox (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      source TEXT NOT NULL,
      chat_id TEXT NOT NULL,
      chat_name TEXT,
      sender TEXT NOT NULL,
      text TEXT NOT NULL,
      images TEXT NOT NULL DEFAULT '[]',
      received_at INTEGER NOT NULL,
      state TEXT NOT NULL DEFAULT 'pending',
      outcome TEXT,
      item_id TEXT
    );
    CREATE INDEX IF NOT EXISTS inbox_ws ON inbox (workspace_id, state, received_at);
  `)
  // Columns added after the first release; CREATE TABLE IF NOT EXISTS leaves older files without them.
  addColumn(db, 'workspaces', 'icon', "TEXT NOT NULL DEFAULT 'layers'")
  addColumn(db, 'workspaces', 'description', "TEXT NOT NULL DEFAULT ''")
  addColumn(db, 'workspaces', 'permission_mode', "TEXT NOT NULL DEFAULT 'default'")
  addColumn(db, 'agents', 'chat_session_id', 'TEXT')
  addColumn(db, 'agents', 'avatar', "TEXT NOT NULL DEFAULT ''")
  addColumn(db, 'items', 'requested_by', 'TEXT')
  addColumn(db, 'items', 'permission_mode', 'TEXT')
  // Tokens each agent spent, one row per finished turn: a task run again or deleted keeps what it already cost.
  const ledgerIsNew = !db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'agent_usage'").get()
  db.exec(`
    CREATE TABLE IF NOT EXISTS agent_usage (
      agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
      at INTEGER NOT NULL,
      tokens INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS agent_usage_by_agent ON agent_usage (agent_id, at);
  `)
  // Every session started for an agent, kept after a new chat, a rerun or the agent's removal replaces it, so none
  // of them ever resumes as a plain chat outside the agent policy.
  const ownersAreNew = !db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'agent_sessions'").get()
  db.exec('CREATE TABLE IF NOT EXISTS agent_sessions (session_id TEXT PRIMARY KEY, agent_id TEXT NOT NULL, kind TEXT NOT NULL)')
  if (ownersAreNew)
    db.exec(`
      INSERT OR IGNORE INTO agent_sessions SELECT chat_session_id, id, 'chat' FROM agents WHERE chat_session_id IS NOT NULL;
      INSERT OR IGNORE INTO agent_sessions SELECT session_id, assignee, 'task' FROM items WHERE session_id IS NOT NULL AND assignee IN (SELECT id FROM agents);
    `)
  if (ledgerIsNew)
    db.exec('INSERT INTO agent_usage (agent_id, at, tokens) SELECT assignee, finished_at, tokens FROM items WHERE tokens > 0 AND finished_at IS NOT NULL AND assignee IN (SELECT id FROM agents)')
  return db
}

function addColumn(db: Database, table: string, column: string, type: string) {
  const has = db.query<{ name: string }, []>(`PRAGMA table_info(${table})`).all().some((c) => c.name === column)
  if (!has) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`)
}

/** A JSON column as an array of strings; anything else reads as empty. */
export function strings(raw: string | null | undefined): string[] {
  try {
    const v = JSON.parse(raw ?? '[]')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

/** A small key-value setting kept in the same database (queue concurrency, pause). */
export function createSettings(db: Database) {
  const get = db.query<{ value: string }, [string]>('SELECT value FROM kv WHERE key = ?')
  const set = db.query('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
  return {
    get: <T>(key: string, fallback: T): T => {
      const row = get.get(key)
      if (!row) return fallback
      try {
        return JSON.parse(row.value) as T
      } catch {
        return fallback
      }
    },
    set: (key: string, value: unknown) => void set.run(key, JSON.stringify(value)),
  }
}

/** Settings as the queue uses them. */
export type Settings = ReturnType<typeof createSettings>
