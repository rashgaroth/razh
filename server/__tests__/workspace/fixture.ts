import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createAgentStore } from '../../agents/store'
import { createInboxStore } from '../../inbox/store'
import { createSettings, openWorkspaceDb } from '../../workspace/db'
import { createItemStore } from '../../workspace/items'
import { createWorkspaceStore } from '../../workspace/store'

/** Fresh workspace stores on an in-memory database and a temp folder, plus one workspace over two temp folders. */
export function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'razh-ws-'))
  const db = openWorkspaceDb(':memory:')
  const changes: string[] = []
  const changed = (id: string) => void changes.push(id)
  const workspaces = createWorkspaceStore(db, join(root, 'workspaces'), changed)
  const agents = createAgentStore(db, changed)
  const items = createItemStore(db, changed)
  const inbox = createInboxStore(db, join(root, 'inbox'), changed)
  const settings = createSettings(db)
  const web = mkdtempSync(join(root, 'web-'))
  const app = mkdtempSync(join(root, 'app-'))
  const ws = workspaces.create({ name: 'Zeta', folders: [web, app], groups: ['123@g.us'], autoRun: false })
  return { db, root, changes, workspaces, agents, items, inbox, settings, ws, web, app }
}
