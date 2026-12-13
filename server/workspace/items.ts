import type { Database } from 'bun:sqlite'
import { strings } from './db'
import { AGENT_MODES, type AgentMode } from './store'

/**
 * Notes and tasks of a workspace. Both can be assigned to Dwi or to one of
 * the workspace's agents. A task an agent works on moves through the queue
 * (queued, running, waiting on an approval) and ends in review, failed or
 * cancelled; Dwi marks reviewed work done.
 */

export type ItemKind = 'note' | 'task'

/** `open` for notes and for tasks nobody has started; the rest follow a task through an agent run. */
export type ItemStatus = 'open' | 'queued' | 'running' | 'waiting' | 'review' | 'done' | 'failed' | 'cancelled'

/** Who an item belongs to: Dwi, an agent's id, or nobody yet. */
export type Assignee = string | null

/** The assignee value that means Dwi rather than an agent. */
export const DWI = 'dwi'

export type Item = {
  id: string
  workspaceId: string
  kind: ItemKind
  title: string
  body: string
  assignee: Assignee
  status: ItemStatus
  /** `inbox` when the inbox pipeline made it, `followup` when it is a question back to Dwi. */
  origin: 'manual' | 'inbox' | 'followup'
  /** How many inbox messages reported the same thing; duplicates add here instead of making new tasks. */
  reports: number
  /** Inbox message ids behind it. */
  sources: string[]
  /** The agent session that worked on it. */
  sessionId?: string
  /** The agent chat that handed this task out; it hears how the run ends. */
  requestedBy?: string
  /** The mode its run starts in, when the chat that handed it out picked one; else the workspace's. */
  permissionMode?: AgentMode
  costUsd?: number
  tokens?: number
  error?: string
  createdAt: number
  updatedAt: number
  finishedAt?: number
}

/** What a caller may set when making or changing an item. */
export type ItemInput = Pick<Item, 'kind' | 'title' | 'body' | 'assignee'> & Partial<Pick<Item, 'status' | 'origin' | 'sources' | 'requestedBy' | 'permissionMode'>>

type Row = {
  id: string
  workspace_id: string
  kind: ItemKind
  title: string
  body: string
  assignee: string | null
  status: ItemStatus
  origin: Item['origin']
  reports: number
  sources: string
  session_id: string | null
  requested_by: string | null
  permission_mode: string | null
  cost_usd: number | null
  tokens: number | null
  error: string | null
  created_at: number
  updated_at: number
  finished_at: number | null
}

const toItem = (r: Row): Item => ({
  id: r.id,
  workspaceId: r.workspace_id,
  kind: r.kind,
  title: r.title,
  body: r.body,
  assignee: r.assignee,
  status: r.status,
  origin: r.origin,
  reports: r.reports,
  sources: strings(r.sources),
  sessionId: r.session_id ?? undefined,
  requestedBy: r.requested_by ?? undefined,
  permissionMode: AGENT_MODES.includes(r.permission_mode as AgentMode) ? (r.permission_mode as AgentMode) : undefined,
  costUsd: r.cost_usd ?? undefined,
  tokens: r.tokens ?? undefined,
  error: r.error ?? undefined,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  finishedAt: r.finished_at ?? undefined,
})

/** Statuses of a task that is still going somewhere: it can take duplicate reports and holds a queue slot or a place in line. */
export const LIVE: ItemStatus[] = ['open', 'queued', 'running', 'waiting']

/** Fields the queue and the pipeline set besides the caller's. */
type Patch = Partial<Omit<Item, 'id' | 'workspaceId' | 'createdAt'>>

const COLUMNS: Record<keyof Patch, string> = {
  kind: 'kind',
  title: 'title',
  body: 'body',
  assignee: 'assignee',
  status: 'status',
  origin: 'origin',
  reports: 'reports',
  sources: 'sources',
  sessionId: 'session_id',
  requestedBy: 'requested_by',
  permissionMode: 'permission_mode',
  costUsd: 'cost_usd',
  tokens: 'tokens',
  error: 'error',
  updatedAt: 'updated_at',
  finishedAt: 'finished_at',
}

/** Notes and tasks in the database; `onChange` hears the workspace of every write. */
export function createItemStore(db: Database, onChange: (workspaceId: string) => void = () => {}) {
  const one = db.query<Row, [string]>('SELECT * FROM items WHERE id = ?')
  const get = (id: string) => {
    const r = one.get(id)
    return r ? toItem(r) : undefined
  }

  function update(id: string, patch: Patch) {
    const keys = (Object.keys(patch) as (keyof Patch)[]).filter((k) => k in COLUMNS)
    if (!keys.length) return get(id)
    const values = keys.map((k) => {
      const v = patch[k]
      return k === 'sources' ? JSON.stringify(v) : (v ?? null)
    })
    const sets = [...keys.map((k) => `${COLUMNS[k]} = ?`), 'updated_at = ?']
    const r = db.query(`UPDATE items SET ${sets.join(', ')} WHERE id = ?`).run(...(values as (string | number | null)[]), Date.now(), id)
    if (!r.changes) return undefined
    const item = get(id)!
    onChange(item.workspaceId)
    return item
  }

  return {
    get,
    list: (workspaceId: string) =>
      db.query<Row, [string]>('SELECT * FROM items WHERE workspace_id = ? ORDER BY created_at DESC').all(workspaceId).map(toItem),
    /** Tasks still going somewhere, for the inbox to fold duplicates into. */
    liveTasks: (workspaceId: string) =>
      db
        .query<Row, string[]>(`SELECT * FROM items WHERE workspace_id = ? AND kind = 'task' AND status IN (${LIVE.map(() => '?').join(',')}) ORDER BY created_at`)
        .all(workspaceId, ...LIVE)
        .map(toItem),
    /** Every task in one of these statuses, oldest first, across workspaces: the queue's view. */
    withStatus: (statuses: ItemStatus[]) =>
      db
        .query<Row, string[]>(`SELECT * FROM items WHERE kind = 'task' AND status IN (${statuses.map(() => '?').join(',')}) ORDER BY created_at`)
        .all(...statuses)
        .map(toItem),
    bySession: (sessionId: string) => {
      const r = db.query<Row, [string]>('SELECT * FROM items WHERE session_id = ?').get(sessionId)
      return r ? toItem(r) : undefined
    },
    /** Tokens an agent's tasks used since `since` (ms), for its daily budget. */
    create(workspaceId: string, input: ItemInput) {
      const id = crypto.randomUUID()
      const now = Date.now()
      db.query(
        'INSERT INTO items (id, workspace_id, kind, title, body, assignee, status, origin, sources, requested_by, permission_mode, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(
        id,
        workspaceId,
        input.kind,
        input.title,
        input.body,
        input.assignee,
        input.status ?? 'open',
        input.origin ?? 'manual',
        JSON.stringify(input.sources ?? []),
        input.requestedBy ?? null,
        input.permissionMode ?? null,
        now,
        now,
      )
      onChange(workspaceId)
      return get(id)!
    },
    update,
    remove(id: string) {
      const item = get(id)
      if (!item) return false
      db.query('DELETE FROM items WHERE id = ?').run(id)
      onChange(item.workspaceId)
      return true
    },
    /** Folds another report of the same thing into a task: counts it, keeps its source, and appends what it adds. */
    addReport(id: string, sourceIds: string[], note?: string) {
      const item = get(id)
      if (!item) return undefined
      const body = note?.trim() ? `${item.body}${item.body ? '\n\n' : ''}Also reported: ${note.trim()}` : item.body
      return update(id, { reports: item.reports + sourceIds.length, sources: [...item.sources, ...sourceIds], body })
    },
    /** Points the tasks a chat handed out at the session it continues in after `/clear`. */
    moveRequester(from: string, to: string) {
      db.query('UPDATE items SET requested_by = ? WHERE requested_by = ?').run(to, from)
    },
    /** Clears an agent from the items it held when it is removed; unfinished tasks go back to open. */
    unassign(agentId: string) {
      db.query("UPDATE items SET assignee = NULL, status = CASE WHEN status = 'queued' THEN 'open' ELSE status END WHERE assignee = ?").run(agentId)
    },
  }
}

/** The store as the queue, the inbox and the routes use it. */
export type ItemStore = ReturnType<typeof createItemStore>
