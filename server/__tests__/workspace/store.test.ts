import { expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { DEFAULT_DAILY_TOKENS } from '../../agents/store'
import { DWI } from '../../workspace/items'
import { fixture } from './fixture'

test('a workspace keeps its folders, groups and CLAUDE.md, and removing it removes its folder', () => {
  const { workspaces, ws, changes } = fixture()
  expect(workspaces.list().map((w) => w.name)).toEqual(['Zeta'])
  expect(ws).toMatchObject({ guideState: 'none', autoRun: false, groups: ['123@g.us'], permissionMode: 'default' })
  expect(existsSync(workspaces.dir(ws.id))).toBe(true)
  expect(workspaces.byGroup('123@g.us').map((w) => w.id)).toEqual([ws.id])

  workspaces.update(ws.id, { autoRun: true, name: 'Zeta Wedding', permissionMode: 'bypassPermissions' })
  expect(workspaces.get(ws.id)).toMatchObject({ autoRun: true, name: 'Zeta Wedding', permissionMode: 'bypassPermissions' })
  expect(workspaces.readGuide(ws.id)).toBe('')
  workspaces.setGuideState(ws.id, 'generating')
  workspaces.writeGuide(ws.id, '# Zeta\n')
  expect(workspaces.readGuide(ws.id)).toBe('# Zeta\n')
  expect(workspaces.get(ws.id)!.guideState).toBe('ready')
  expect(changes.length).toBeGreaterThan(3)

  expect(workspaces.remove(ws.id)).toBe(true)
  expect(existsSync(workspaces.dir(ws.id))).toBe(false)
  expect(workspaces.list()).toEqual([])
})

test('items count duplicate reports, and agents leave their items when removed', () => {
  const { items, agents, ws, web, app, workspaces } = fixture()
  const agent = agents.create(ws.id, { name: 'Dev', role: 'r', prompt: '', tools: ['Read', 'Edit'], folders: [web, app], dailyTokens: DEFAULT_DAILY_TOKENS, enabled: true })
  const task = items.create(ws.id, { kind: 'task', title: 'Fix login', body: 'Broken on iOS', assignee: agent.id })
  items.update(task.id, { status: 'queued' })
  expect(items.liveTasks(ws.id).map((t) => t.id)).toEqual([task.id])
  expect(items.addReport(task.id, ['m1', 'm2'], 'Also on Android')).toMatchObject({ reports: 3, sources: ['m1', 'm2'], body: 'Broken on iOS\n\nAlso reported: Also on Android' })

  items.update(task.id, { status: 'review' })
  // Spent tokens stay booked to the agent after the task that spent them is gone.
  const spent = items.create(ws.id, { kind: 'task', title: 'Spent', body: '', assignee: agent.id })
  agents.spend(agent.id, 500)
  items.remove(spent.id)
  expect(agents.spentSince(agent.id, 0)).toBe(500)
  expect(agents.spentSince(agent.id, Date.now() + 1)).toBe(0)

  agents.trimFolders(ws.id, [web])
  expect(agents.get(agent.id)!.folders).toEqual([web])

  const queued = items.create(ws.id, { kind: 'task', title: 'Other', body: '', assignee: agent.id, status: 'queued' })
  items.unassign(agent.id)
  expect(items.get(queued.id)).toMatchObject({ assignee: null, status: 'open' })
  expect(items.get(task.id)).toMatchObject({ assignee: null, status: 'review' })

  const note = items.create(ws.id, { kind: 'note', title: 'Venue', body: 'Bandung', assignee: DWI })
  expect(items.list(ws.id).map((i) => i.id)).toContain(note.id)
  // Deleting the workspace takes its items with it.
  workspaces.remove(ws.id)
  expect(items.get(note.id)).toBeUndefined()
})

test('inbox keeps allowed images only and hands out pending messages oldest first', () => {
  const { inbox, ws } = fixture()
  const png = new Uint8Array([137, 80, 78, 71])
  const a = inbox.add(ws.id, {
    source: 'simulated',
    chatId: ws.id,
    sender: 'Rina',
    text: 'Tombol bayar error',
    images: [
      { mediaType: 'image/png', data: png },
      { mediaType: 'image/svg+xml', data: png },
    ],
    at: 2,
  })
  inbox.add(ws.id, { source: 'simulated', chatId: ws.id, sender: 'Budi', text: 'Halo', images: [], at: 1 })
  expect(a.images).toEqual([`${a.id}-0.png`])
  expect(inbox.image(a.images[0]!)).toEqual(Buffer.from(png))
  expect(inbox.image('../../etc/passwd')).toBeUndefined()
  expect(inbox.pending(ws.id, 10).map((m) => m.sender)).toEqual(['Budi', 'Rina'])
  expect(inbox.waiting()).toEqual([{ workspace_id: ws.id, first: 1, n: 2 }])

  inbox.setState([a.id], 'processing')
  inbox.recover()
  expect(inbox.get(a.id)!.state).toBe('pending')
  inbox.settle(a.id, 'task', 'item-1')
  expect(inbox.get(a.id)).toMatchObject({ state: 'done', outcome: 'task', itemId: 'item-1' })
})

test('a workspace keeps its icon and description, and an older database gains the columns', async () => {
  const { Database } = await import('bun:sqlite')
  const { openWorkspaceDb } = await import('../../workspace/db')
  const { mkdtempSync } = await import('node:fs')
  const { join } = await import('node:path')
  const { tmpdir } = await import('node:os')
  const path = join(mkdtempSync(join(tmpdir(), 'razh-db-')), 'old.db')
  const old = new Database(path, { create: true })
  old.exec("CREATE TABLE workspaces (id TEXT PRIMARY KEY, name TEXT NOT NULL, folders TEXT NOT NULL, groups_json TEXT NOT NULL DEFAULT '[]', auto_run INTEGER NOT NULL DEFAULT 0, guide_state TEXT NOT NULL DEFAULT 'none', guide_error TEXT, created_at INTEGER NOT NULL)")
  old.exec("INSERT INTO workspaces (id, name, folders, created_at) VALUES ('w1', 'Old', '[]', 1)")
  old.close()
  const db = openWorkspaceDb(path)
  expect(db.query('SELECT icon, description FROM workspaces').get()).toEqual({ icon: 'layers', description: '' })

  const { workspaces, ws } = fixture()
  expect(ws).toMatchObject({ icon: 'layers', description: '' })
  expect(workspaces.update(ws.id, { icon: 'rocket', description: 'Wedding planner' })).toMatchObject({ icon: 'rocket', description: 'Wedding planner' })
})
