import { expect, test } from 'bun:test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createTeam, finalReply, updateText } from '../../agents/team'
import { fixture } from '../workspace/fixture'

function setup(opts: { spent?: boolean } = {}) {
  const f = fixture()
  const enqueued: string[] = []
  const cancelled: string[] = []
  const said: { sessionId: string; text: string }[] = []
  const transcripts = new Map<string, { type: string; content: { type: string; text?: string }[] }[]>()
  const team = createTeam({
    ...f,
    enqueue: (id) => void enqueued.push(id),
    cancel: (id, reason) => void cancelled.push(`${id}:${reason}`),
    modeOf: (id) => (id === 'chat-bypass' ? 'bypassPermissions' : id === 'chat-plan' ? 'plan' : undefined),
    readMessages: async (id) => transcripts.get(id) ?? [],
    send: async (sessionId, text) => {
      if (opts.spent) throw new Error('Fullstack used its tokens for today.')
      said.push({ sessionId, text })
    },
  })
  const input = { role: 'Builds things', prompt: '', tools: ['Read' as const], folders: [f.web], dailyTokens: 1000, enabled: true }
  const lead = f.agents.create(f.ws.id, { ...input, name: 'Fullstack' })
  const reviewer = f.agents.create(f.ws.id, { ...input, name: 'Code reviewer' })
  const off = f.agents.create(f.ws.id, { ...input, name: 'Marketing', enabled: false })
  return { ...f, team, enqueued, cancelled, said, transcripts, lead, reviewer, off }
}

test("a chat hands work to itself or a teammate by name; the run starts in the chat's mode and reports to it", () => {
  const { team, ws, lead, reviewer, enqueued, items } = setup()
  const own = team.assign('chat-bypass', lead, ws, { title: ' Fix checkout ', brief: 'The 500 on pay.' })
  expect(own).toMatchObject({
    title: 'Fix checkout',
    body: 'The 500 on pay.',
    assignee: lead.id,
    requestedBy: 'chat-bypass',
    permissionMode: 'bypassPermissions',
  })
  const review = team.assign('chat-plan', lead, ws, { title: 'Review PR 4', brief: 'Look for bugs.', agent: 'code REVIEWER' })
  // Plan is no agent mode: the run starts in the workspace's.
  expect(review).toMatchObject({ assignee: reviewer.id, permissionMode: undefined })
  expect(enqueued).toEqual([own.id, review.id])
  expect(items.get(own.id)?.kind).toBe('task')
})

test('a task for nobody, for an agent turned off or with no title is refused', () => {
  const { team, ws, lead } = setup()
  expect(() => team.assign('c', lead, ws, { title: 'X', brief: '', agent: 'Designer' })).toThrow(
    'No agent named "Designer" here. The team: Fullstack, Code reviewer, Marketing.',
  )
  expect(() => team.assign('c', lead, ws, { title: 'X', brief: '', agent: 'Marketing' })).toThrow('Marketing is turned off')
  expect(() => team.assign('c', lead, ws, { title: '  ', brief: '' })).toThrow('A task needs a title.')
})

test("a report reads the run's final reply, and only tasks of the workspace", async () => {
  const { team, ws, lead, items, transcripts, workspaces } = setup()
  const t = team.assign('chat', lead, ws, { title: 'Fix', brief: '' })
  expect((await team.report(ws, t.id)).finalReply).toBe('The run has not replied yet.')
  items.update(t.id, { sessionId: 'run-1', status: 'review', costUsd: 0.2 })
  transcripts.set('run-1', [
    { type: 'assistant', content: [{ type: 'text', text: 'Looking.' }] },
    { type: 'user', content: [{ type: 'text', text: 'ok' }] },
    { type: 'assistant', content: [{ type: 'text', text: 'Opened PR #4.' }, { type: 'tool_use' }] },
  ])
  expect(await team.report(ws, t.id)).toMatchObject({ status: 'review', agent: 'Fullstack', costUsd: 0.2, finalReply: 'Opened PR #4.' })
  const other = workspaces.create({ name: 'Other', folders: [ws.folders[0]!], groups: [], autoRun: false })
  await expect(team.report(other, t.id)).rejects.toThrow('No task with this id here.')
})

test('a chat shares only raster images inside the workspace folders', () => {
  const { team, ws, web, root } = setup()
  writeFileSync(join(web, 'shot.png'), 'png')
  writeFileSync(join(web, 'notes.txt'), 'text')
  writeFileSync(join(root, 'outside.png'), 'png')
  expect(team.imageAt(ws, join(web, 'shot.png'))).toEqual({ mediaType: 'image/png', data: Buffer.from('png').toString('base64') })
  expect(() => team.imageAt(ws, join(root, 'outside.png'))).toThrow('Only images inside the workspace folders')
  expect(() => team.imageAt(ws, join(web, 'notes.txt'))).toThrow('Only PNG, JPEG, GIF and WebP')
  expect(() => team.imageAt(ws, join(web, 'gone.png'))).toThrow('No file at')
})

test('a settled task tells the chat that handed it out; others and spent chats stay quiet', async () => {
  const { team, ws, lead, items, said } = setup()
  const t = team.assign('chat-1', lead, ws, { title: 'Fix "pay"', brief: '' })
  await team.settled(items.update(t.id, { status: 'review' })!)
  expect(said).toHaveLength(1)
  expect(said[0]!.sessionId).toBe('chat-1')
  expect(said[0]!.text).toStartWith(`<team-update task="${t.id}" agent="Fullstack" status="review">Fix 'pay'</team-update>`)
  expect(said[0]!.text).toContain('task_report')

  await team.settled(items.update(t.id, { status: 'cancelled' })!)
  const manual = items.create(ws.id, { kind: 'task', title: 'By hand', body: '', assignee: lead.id, status: 'review' })
  await team.settled(manual)
  expect(said).toHaveLength(1)

  const spent = setup({ spent: true })
  const s = spent.team.assign('chat-2', spent.lead, spent.ws, { title: 'X', brief: '' })
  await spent.team.settled(spent.items.update(s.id, { status: 'failed' })!)
  expect(spent.said).toEqual([])
})

test('tasks a chat handed out follow it through /clear', async () => {
  const { team, ws, lead, items } = setup()
  const t = team.assign('chat-1', lead, ws, { title: 'Fix', brief: '' })
  team.observe('chat-1', { type: 'moved', sessionId: 'chat-1', to: 'chat-2' })
  expect(items.get(t.id)?.requestedBy).toBe('chat-2')
})

test('the final reply is the last assistant text, and an update names the state', () => {
  expect(finalReply([{ type: 'assistant', content: [{ type: 'tool_use' }] }])).toBeUndefined()
  const { items, ws, lead } = setup()
  const t = items.create(ws.id, { kind: 'task', title: 'Fix', body: '', assignee: lead.id, status: 'waiting' })
  expect(updateText(t, 'Fullstack')).toContain('the task is waiting for approval')
})
