import { expect, test } from 'bun:test'
import { createAgentQueue } from '../../agents/queue'
import type { SendOptions } from '../../claude/runner'
import { fixture } from '../workspace/fixture'

function setup(opts: { fail?: boolean } = {}) {
  const f = fixture()
  const sent: { id: string; text: string; opts: SendOptions }[] = []
  const stopped: string[] = []
  const notes: string[] = []
  const settled: string[] = []
  const queue = createAgentQueue({
    workspaces: f.workspaces,
    agents: f.agents,
    items: f.items,
    settings: f.settings,
    send: async (id, text, o) => {
      if (opts.fail) throw new Error('No claude binary.')
      sent.push({ id, text, opts: o })
    },
    stop: (id) => void stopped.push(id),
    isLive: () => false,
    notify: (title, body) => void notes.push(`${title}: ${body}`),
    onSettled: (t) => void settled.push(`${t.title}:${t.status}`),
  })
  const agent = f.agents.create(f.ws.id, { name: 'Fullstack', role: 'Fixes bugs', prompt: 'Be careful.', tools: ['Read', 'Edit', 'Bash'], folders: [f.web], dailyTokens: 1000, enabled: true })
  const task = (title: string) => f.items.create(f.ws.id, { kind: 'task', title, body: '', assignee: agent.id })
  return { ...f, queue, sent, stopped, notes, settled, agent, task }
}

test("a task run starts in its workspace's permission mode", async () => {
  const { queue, sent, task, ws, workspaces } = setup()
  workspaces.update(ws.id, { permissionMode: 'bypassPermissions' })
  queue.enqueue(task('A').id)
  await Bun.sleep(0)
  expect(sent[0]!.opts.newSession?.permissionMode).toBe('bypassPermissions')
})

test("a task a chat handed out runs in the chat's mode, and reports how its run settled, but not a stop", async () => {
  const { queue, sent, settled, items, agent, ws, task } = setup()
  const handed = items.create(ws.id, { kind: 'task', title: 'Fix', body: '', assignee: agent.id, requestedBy: 'chat-1', permissionMode: 'acceptEdits' })
  queue.enqueue(handed.id)
  await Bun.sleep(0)
  expect(sent[0]!.opts.newSession?.permissionMode).toBe('acceptEdits')
  const run = items.get(handed.id)!.sessionId!
  queue.observe(run, { type: 'status', sessionId: run, status: 'waiting' })
  queue.observe(run, { type: 'status', sessionId: run, status: 'running' })
  queue.observe(run, { type: 'turn-end', sessionId: run, isError: false, costUsd: 0.01, tokens: 10, result: 'Done' })
  expect(settled).toEqual(['Fix:waiting', 'Fix:review'])

  const other = task('Other')
  queue.enqueue(other.id)
  await Bun.sleep(0)
  queue.cancel(other.id)
  expect(settled).toEqual(['Fix:waiting', 'Fix:review'])
  expect(items.get(other.id)?.error).toBe('Stopped by Dwi.')
})

test('two tasks run at once by default, the rest wait in line, and a finished run frees its slot', async () => {
  const { queue, sent, stopped, items, task, web, ws, workspaces } = setup()
  const [a, b, c] = [task('A'), task('B'), task('C')]
  for (const t of [a, b, c]) queue.enqueue(t.id)
  await Bun.sleep(0)
  expect(sent.map((s) => s.text.split('\n')[0])).toEqual(['Task: A', 'Task: B'])
  expect(queue.state()).toMatchObject({ running: 2, queued: 1, concurrency: 2, paused: false })
  const run = sent[0]!
  expect(run.opts.newSession).toEqual({ cwd: workspaces.dir(ws.id), model: undefined, permissionMode: 'default' })
  expect(run.opts.agent!.dirs).toEqual(ws.folders)
  expect(run.opts.agent!.judge('Edit', { file_path: `${web}/x.ts` }).behavior).toBe('allow')
  expect(run.opts.agent!.judge('Bash', { command: 'gh pr merge 1' }).behavior).toBe('ask')
  expect(run.text).toContain('agent/fullstack/')

  queue.observe(run.id, { type: 'status', sessionId: run.id, status: 'waiting' })
  expect(items.get(a.id)!.status).toBe('waiting')
  queue.observe(run.id, { type: 'status', sessionId: run.id, status: 'running' })
  queue.observe(run.id, { type: 'turn-end', sessionId: run.id, isError: false, costUsd: 0.1, tokens: 300, result: 'Opened PR #4' })
  await Bun.sleep(5)
  expect(items.get(a.id)).toMatchObject({ status: 'review', tokens: 300, costUsd: 0.1 })
  expect(stopped).toEqual([run.id])
  expect(sent.map((s) => s.text.split('\n')[0])).toEqual(['Task: A', 'Task: B', 'Task: C'])
})

test('an agent over its daily token budget waits, and kill all stops every run and pauses the queue', async () => {
  const { queue, sent, stopped, items, task, agents, agent } = setup()
  const a = task('A')
  queue.enqueue(a.id)
  await Bun.sleep(0)
  queue.observe(sent[0]!.id, { type: 'turn-end', sessionId: sent[0]!.id, isError: false, tokens: 5000 })
  const b = task('B')
  queue.enqueue(b.id)
  await Bun.sleep(0)
  expect(sent.length).toBe(1)
  expect(items.get(b.id)!.error).toContain('daily token budget')

  agents.update(agent.id, { dailyTokens: 100_000 })
  queue.pump()
  await Bun.sleep(0)
  expect(sent.length).toBe(2)
  const c = task('C')
  queue.enqueue(c.id)
  await Bun.sleep(0)
  expect(queue.killAll()).toBe(2)
  await Bun.sleep(5)
  expect(items.get(b.id)).toMatchObject({ status: 'cancelled', error: 'Stopped by Kill all.' })
  expect(stopped).toContain(sent[1]!.id)
  expect(queue.state()).toMatchObject({ paused: true, running: 0 })
  const d = task('D')
  queue.enqueue(d.id)
  await Bun.sleep(0)
  expect(items.get(d.id)!.status).toBe('queued')
  queue.resume()
  await Bun.sleep(0)
  expect(items.get(d.id)!.status).toBe('running')
})

test('a failed start, a failed turn and a cancel each end the task', async () => {
  const failing = setup({ fail: true })
  const t = failing.task('A')
  failing.queue.enqueue(t.id)
  await Bun.sleep(5)
  expect(failing.items.get(t.id)).toMatchObject({ status: 'failed', error: 'No claude binary.' })

  const { queue, sent, items, task, notes } = setup()
  const a = task('A')
  queue.enqueue(a.id)
  await Bun.sleep(0)
  queue.observe(sent[0]!.id, { type: 'turn-end', sessionId: sent[0]!.id, isError: true })
  expect(items.get(a.id)!.status).toBe('failed')
  expect(notes).toEqual(['Fullstack: Failed: A'])
  const b = task('B')
  queue.enqueue(b.id)
  await Bun.sleep(0)
  queue.cancel(b.id)
  expect(items.get(b.id)).toMatchObject({ status: 'cancelled', error: 'Stopped by Dwi.' })
  expect(() => queue.enqueue(items.create(a.workspaceId, { kind: 'task', title: 'x', body: '', assignee: null }).id)).toThrow('Assign the task to an agent first.')
})

test('tasks left running by a previous process are marked failed on start', () => {
  const f = fixture()
  const t = f.items.create(f.ws.id, { kind: 'task', title: 'A', body: '', assignee: null, status: 'running' })
  createAgentQueue({ ...f, send: async () => {}, stop: () => {}, isLive: () => false, notify: () => {} })
  expect(f.items.get(t.id)).toMatchObject({ status: 'failed', error: 'RAZH stopped before this task finished.' })
})

test('a run that goes idle without a result fails and frees its slot', async () => {
  const { queue, sent, items, task } = setup()
  const a = task('A')
  queue.enqueue(a.id)
  await Bun.sleep(0)
  queue.observe(sent[0]!.id, { type: 'status', sessionId: sent[0]!.id, status: 'idle' })
  await Bun.sleep(5)
  expect(items.get(a.id)).toMatchObject({ status: 'failed', error: 'The run stopped before it finished.' })
  expect(queue.state().running).toBe(0)
})

test('tokens stay booked when a task runs again, and the direct chat counts too', async () => {
  const { queue, sent, agents, agent, task } = setup()
  const a = task('A')
  queue.enqueue(a.id)
  await Bun.sleep(0)
  queue.observe(sent[0]!.id, { type: 'turn-end', sessionId: sent[0]!.id, isError: false, tokens: 400 })
  queue.enqueue(a.id)
  await Bun.sleep(0)
  expect(queue.usedToday(agents.get(agent.id)!)).toBe(400)
  agents.own('chat-1', agent.id, 'chat')
  queue.observe('chat-1', { type: 'turn-end', sessionId: 'chat-1', isError: false, tokens: 100 })
  expect(queue.usedToday(agents.get(agent.id)!)).toBe(500)
})

test('dropping a workspace stops its runs without starting its queued tasks', async () => {
  const { queue, sent, items, task, settings, ws } = setup()
  settings.set('queue.concurrency', 1)
  const [a, b] = [task('A'), task('B')]
  queue.enqueue(a.id)
  queue.enqueue(b.id)
  await Bun.sleep(0)
  queue.dropWorkspace(ws.id)
  await Bun.sleep(0)
  expect(sent).toHaveLength(1)
  expect(items.get(a.id)!.status).toBe('cancelled')
  expect(items.get(b.id)!.status).toBe('open')
})

test('kill all and dropping a workspace stop the agents\' direct chats too', async () => {
  const { queue, stopped, agents, agent, ws } = setup()
  agents.own('chat-a', agent.id, 'chat')
  queue.killAll()
  expect(stopped).toContain('chat-a')
  stopped.length = 0
  queue.dropWorkspace(ws.id)
  expect(stopped).toContain('chat-a')
})

test('/clear in a running task moves the task with it instead of failing it', async () => {
  const { queue, sent, items, task } = setup()
  const a = task('A')
  queue.enqueue(a.id)
  await Bun.sleep(0)
  const old = sent[0]!.id
  queue.observe(old, { type: 'status', sessionId: old, status: 'idle' })
  queue.observe(old, { type: 'moved', sessionId: old, to: 'new-id' })
  await Bun.sleep(5)
  expect(items.get(a.id)).toMatchObject({ status: 'running', sessionId: 'new-id' })
})

test('removing an agent stops its sessions and frees its tasks', async () => {
  const { queue, sent, stopped, items, agent, task } = setup()
  const a = task('A')
  queue.enqueue(a.id)
  await Bun.sleep(0)
  queue.dropAgent(agent.id)
  expect(stopped).toContain(sent[0]!.id)
  expect(items.get(a.id)).toMatchObject({ status: 'cancelled', assignee: null })
})
