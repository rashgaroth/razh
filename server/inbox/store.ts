import type { Database } from 'bun:sqlite'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { APP_DIR } from '../core/guard'
import { strings } from '../workspace/db'

/**
 * Inbox messages of each workspace. Text sits in the database; images are
 * files under `~/.razh/inbox`, named by message. A message is `pending`
 * until a triage pass decides what it becomes.
 */

/** Image types Claude reads; anything else is dropped at the door. */
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'] as const
/** Largest image kept, matching what the API takes per image. */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024
/** Images kept per message. */
export const MAX_IMAGES = 4
/** Characters of text kept per message. */
export const MAX_TEXT = 4000

/** What a pass made of a message. */
export type Outcome = 'task' | 'duplicate' | 'note' | 'followup' | 'ignored'

export type InboxState = 'pending' | 'processing' | 'done' | 'error'

/** A message as it arrives from a source. */
export type Incoming = {
  source: string
  chatId: string
  chatName?: string
  sender: string
  text: string
  images: { mediaType: string; data: Uint8Array }[]
  at: number
}

export type InboxMessage = {
  id: string
  workspaceId: string
  source: string
  chatId: string
  chatName?: string
  sender: string
  text: string
  /** Image file names under the inbox folder. */
  images: string[]
  receivedAt: number
  state: InboxState
  outcome?: Outcome
  /** The note or task it became or joined. */
  itemId?: string
}

type Row = {
  id: string
  workspace_id: string
  source: string
  chat_id: string
  chat_name: string | null
  sender: string
  text: string
  images: string
  received_at: number
  state: InboxState
  outcome: Outcome | null
  item_id: string | null
}

const toMessage = (r: Row): InboxMessage => ({
  id: r.id,
  workspaceId: r.workspace_id,
  source: r.source,
  chatId: r.chat_id,
  chatName: r.chat_name ?? undefined,
  sender: r.sender,
  text: r.text,
  images: strings(r.images),
  receivedAt: r.received_at,
  state: r.state,
  outcome: r.outcome ?? undefined,
  itemId: r.item_id ?? undefined,
})

const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp' }
/** Media type of a stored image, from its extension. */
export const mediaTypeOf = (file: string) => Object.entries(EXT).find(([, ext]) => file.endsWith(`.${ext}`))?.[0] ?? 'image/jpeg'

/** Messages a workspace keeps; older handled ones (and their images) are pruned. */
const KEEP = 500

/** The inbox in the database, images under `dir`; `onChange` hears the workspace of every write. */
export function createInboxStore(db: Database, dir = join(APP_DIR, 'inbox'), onChange: (workspaceId: string) => void = () => {}) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const one = db.query<Row, [string]>('SELECT * FROM inbox WHERE id = ?')
  const get = (id: string) => {
    const r = one.get(id)
    return r ? toMessage(r) : undefined
  }
  const dropImages = (files: string[]) => files.forEach((f) => rmSync(join(dir, f), { force: true }))

  function prune(workspaceId: string) {
    const old = db
      .query<Row, [string, number]>("SELECT * FROM inbox WHERE workspace_id = ? AND state = 'done' ORDER BY received_at DESC LIMIT -1 OFFSET ?")
      .all(workspaceId, KEEP)
    for (const r of old) dropImages(strings(r.images))
    if (old.length) db.query(`DELETE FROM inbox WHERE id IN (${old.map(() => '?').join(',')})`).run(...old.map((r) => r.id))
  }

  return {
    get,
    /** Newest first. */
    list: (workspaceId: string, limit = 200) =>
      db.query<Row, [string, number]>('SELECT * FROM inbox WHERE workspace_id = ? ORDER BY received_at DESC LIMIT ?').all(workspaceId, limit).map(toMessage),
    /** Oldest first: what the next triage pass takes. */
    pending: (workspaceId: string, limit: number) =>
      db
        .query<Row, [string, number]>("SELECT * FROM inbox WHERE workspace_id = ? AND state = 'pending' ORDER BY received_at LIMIT ?")
        .all(workspaceId, limit)
        .map(toMessage),
    /** Workspaces with pending messages, and when the oldest arrived. */
    waiting: () =>
      db.query<{ workspace_id: string; first: number; n: number }, []>(
        "SELECT workspace_id, MIN(received_at) AS first, COUNT(*) AS n FROM inbox WHERE state = 'pending' GROUP BY workspace_id",
      ).all(),
    add(workspaceId: string, m: Incoming) {
      const id = crypto.randomUUID()
      const images = m.images
        .filter((img) => IMAGE_TYPES.includes(img.mediaType as never) && img.data.byteLength <= MAX_IMAGE_BYTES)
        .slice(0, MAX_IMAGES)
        .map((img, i) => {
          const file = `${id}-${i}.${EXT[img.mediaType]}`
          writeFileSync(join(dir, file), img.data, { mode: 0o600 })
          return file
        })
      db.query(
        'INSERT INTO inbox (id, workspace_id, source, chat_id, chat_name, sender, text, images, received_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(id, workspaceId, m.source, m.chatId, m.chatName ?? null, m.sender.slice(0, 200), m.text.slice(0, MAX_TEXT), JSON.stringify(images), m.at)
      prune(workspaceId)
      onChange(workspaceId)
      return get(id)!
    },
    setState(ids: string[], state: InboxState) {
      if (!ids.length) return
      const rows = db.query(`UPDATE inbox SET state = ? WHERE id IN (${ids.map(() => '?').join(',')}) RETURNING workspace_id`).all(state, ...ids) as { workspace_id: string }[]
      new Set(rows.map((r) => r.workspace_id)).forEach(onChange)
    },
    /** Records what a pass made of a message. */
    settle(id: string, outcome: Outcome, itemId?: string) {
      const r = db.query("UPDATE inbox SET state = 'done', outcome = ?, item_id = ? WHERE id = ? RETURNING workspace_id").get(outcome, itemId ?? null, id) as
        | { workspace_id: string }
        | null
      if (r) onChange(r.workspace_id)
    },
    /** An image's bytes, for the triage pass and the page. */
    image: (file: string) => (/^[\w-]+\.(?:jpg|png|gif|webp)$/.test(file) ? readFileSync(join(dir, file)) : undefined),
    /** Puts messages back in line for another pass. */
    retry: (workspaceId: string) => {
      db.query("UPDATE inbox SET state = 'pending' WHERE workspace_id = ? AND state = 'error'").run(workspaceId)
      onChange(workspaceId)
    },
    /** Deletes a workspace's images; its rows go with the workspace. */
    purge: (workspaceId: string) =>
      dropImages(db.query<Row, [string]>('SELECT * FROM inbox WHERE workspace_id = ?').all(workspaceId).flatMap((r) => strings(r.images))),
    /** Messages a pass was working on when RAZH stopped go back in line. */
    recover: () => void db.query("UPDATE inbox SET state = 'pending' WHERE state = 'processing'").run(),
  }
}

/** The store as the pipeline, the sources and the routes use it. */
export type InboxStore = ReturnType<typeof createInboxStore>
