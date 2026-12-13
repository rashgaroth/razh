import { expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { removeWorkspace } from '../../workspace/remove'
import { fixture } from './fixture'

function setup(state = 'open') {
  const f = fixture()
  const calls = { dropped: [] as string[], stopped: [] as string[], deleted: [] as string[], logouts: 0 }
  const agent = f.agents.create(f.ws.id, { name: 'Dev', role: '', prompt: '', tools: ['Read'], folders: [], dailyTokens: 1000, enabled: true })
  f.agents.own('chat-1', agent.id, 'chat')
  f.agents.own('run-1', agent.id, 'task')
  f.inbox.add(f.ws.id, { source: 'whatsapp', chatId: '123@g.us', sender: 'Ana', text: 'Checkout fails', images: [], at: 1 })
  const deps = {
    ...f,
    dropWorkspace: (id: string) => void calls.dropped.push(id),
    // A chat a /clear moved is found by its folder, not by the agent's records.
    sessionsIn: async (dir: string) => (dir === f.workspaces.dir(f.ws.id) ? ['run-1', 'cleared-1'] : []),
    stop: (id: string) => void calls.stopped.push(id),
    deleteSession: async (id: string) => {
      if (id === 'run-1') throw new Error('Session not found.')
      calls.deleted.push(id)
    },
    whatsapp: { status: () => ({ state }), logout: async () => void calls.logouts++ },
  }
  return { f, calls, deps }
}

test('deleting a workspace removes its sessions, its data and its folder, and the WhatsApp link once nothing uses it', async () => {
  const { f, calls, deps } = setup()
  const dir = f.workspaces.dir(f.ws.id)
  expect(existsSync(dir)).toBe(true)

  const done = await removeWorkspace(f.ws.id, deps)
  expect(done).toEqual({ removed: true, sessions: 2, unlinked: true })
  expect(calls.dropped).toEqual([f.ws.id])
  expect(calls.stopped.sort()).toEqual(['chat-1', 'cleared-1', 'run-1'])
  expect(calls.deleted.sort()).toEqual(['chat-1', 'cleared-1'])
  expect(calls.logouts).toBe(1)
  expect(f.workspaces.get(f.ws.id)).toBeUndefined()
  expect(f.agents.list(f.ws.id)).toEqual([])
  expect(f.inbox.list(f.ws.id)).toEqual([])
  expect(existsSync(dir)).toBe(false)
  // The project folders stay.
  expect(existsSync(f.web)).toBe(true)

  expect(await removeWorkspace(f.ws.id, deps)).toEqual({ removed: false, sessions: 0, unlinked: false })
})

test('WhatsApp stays linked while another workspace listens to a group, or when it was never linked', async () => {
  const { f, calls, deps } = setup()
  f.workspaces.create({ name: 'Mager', folders: [f.app], groups: ['456@g.us'], autoRun: false })
  expect((await removeWorkspace(f.ws.id, deps)).unlinked).toBe(false)
  expect(calls.logouts).toBe(0)

  const off = setup('off')
  expect((await removeWorkspace(off.f.ws.id, off.deps)).unlinked).toBe(false)
  expect(off.calls.logouts).toBe(0)
})
