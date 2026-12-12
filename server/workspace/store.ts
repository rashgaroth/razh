import type { Database } from 'bun:sqlite'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { APP_DIR } from '../core/guard'
import { strings } from './db'

/**
 * Workspaces: a name over one to three project folders (for example a web
 * app and its mobile app). Each gets its own folder under `~/.razh/workspaces`
 * holding the workspace CLAUDE.md; agents run there with the project folders
 * added as extra working directories.
 */

/** Folders one workspace may group. */
export const MAX_FOLDERS = 3

/** Where the workspace CLAUDE.md stands: never made, being written, written, or failed. */
export type GuideState = 'none' | 'generating' | 'ready' | 'error'

export type Workspace = {
  id: string
  name: string
  folders: string[]
  /** WhatsApp group ids whose messages land in this workspace's inbox. */
  groups: string[]
  /** Tasks the inbox gives an agent start on their own; off means they wait for a Run. */
  autoRun: boolean
  guideState: GuideState
  guideError?: string
  createdAt: number
}

/** What a caller may set. */
export type WorkspaceInput = Pick<Workspace, 'name' | 'folders' | 'groups' | 'autoRun'>

type Row = {
  id: string
  name: string
  folders: string
  groups_json: string
  auto_run: number
  guide_state: GuideState
  guide_error: string | null
  created_at: number
}

const toWorkspace = (r: Row): Workspace => ({
  id: r.id,
  name: r.name,
  folders: strings(r.folders),
  groups: strings(r.groups_json),
  autoRun: !!r.auto_run,
  guideState: r.guide_state,
  guideError: r.guide_error ?? undefined,
  createdAt: r.created_at,
})

/** Workspaces in the database; `root` holds each one's folder, `onChange` hears every write. */
export function createWorkspaceStore(db: Database, root = join(APP_DIR, 'workspaces'), onChange: (id: string) => void = () => {}) {
  const all = db.query<Row, []>('SELECT * FROM workspaces ORDER BY created_at')
  const one = db.query<Row, [string]>('SELECT * FROM workspaces WHERE id = ?')
  const get = (id: string) => {
    const r = one.get(id)
    return r ? toWorkspace(r) : undefined
  }
  const dir = (id: string) => join(root, id)
  const guidePath = (id: string) => join(dir(id), 'CLAUDE.md')

  return {
    list: () => all.all().map(toWorkspace),
    get,
    /** The workspace's own folder: agents' working directory, home of its CLAUDE.md. */
    dir,
    create(input: WorkspaceInput) {
      const id = crypto.randomUUID()
      db.query('INSERT INTO workspaces (id, name, folders, groups_json, auto_run, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
        id,
        input.name,
        JSON.stringify(input.folders),
        JSON.stringify(input.groups),
        input.autoRun ? 1 : 0,
        Date.now(),
      )
      mkdirSync(dir(id), { recursive: true, mode: 0o700 })
      onChange(id)
      return get(id)!
    },
    update(id: string, patch: Partial<WorkspaceInput>) {
      const w = get(id)
      if (!w) throw new Error('No workspace with this id.')
      const next = { ...w, ...patch }
      db.query('UPDATE workspaces SET name = ?, folders = ?, groups_json = ?, auto_run = ? WHERE id = ?').run(
        next.name,
        JSON.stringify(next.folders),
        JSON.stringify(next.groups),
        next.autoRun ? 1 : 0,
        id,
      )
      onChange(id)
      return get(id)!
    },
    remove(id: string) {
      const gone = db.query('DELETE FROM workspaces WHERE id = ?').run(id).changes > 0
      if (gone) {
        rmSync(dir(id), { recursive: true, force: true })
        onChange(id)
      }
      return gone
    },
    setGuideState(id: string, state: GuideState, error?: string) {
      db.query('UPDATE workspaces SET guide_state = ?, guide_error = ? WHERE id = ?').run(state, error ?? null, id)
      onChange(id)
    },
    /** The workspace CLAUDE.md, or '' when there is none yet. */
    readGuide(id: string) {
      try {
        return readFileSync(guidePath(id), 'utf8')
      } catch {
        return ''
      }
    },
    writeGuide(id: string, text: string) {
      mkdirSync(dir(id), { recursive: true, mode: 0o700 })
      writeFileSync(guidePath(id), text, { mode: 0o600 })
      db.query("UPDATE workspaces SET guide_state = 'ready', guide_error = NULL WHERE id = ?").run(id)
      onChange(id)
    },
    /** Workspaces listening to a WhatsApp group. */
    byGroup: (groupId: string) => all.all().map(toWorkspace).filter((w) => w.groups.includes(groupId)),
  }
}

/** The store as routes, agents and the inbox use it. */
export type WorkspaceStore = ReturnType<typeof createWorkspaceStore>
