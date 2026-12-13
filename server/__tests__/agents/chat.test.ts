import { expect, test } from 'bun:test'
import { createAgentSessions } from '../../agents/chat'
import type { SendOptions } from '../../claude/runner'
import { fixture } from '../workspace/fixture'

const agentInput = (folders: string[]) => ({ name: 'Fullstack', role: 'Fixes bugs', prompt: 'Be careful.', folders, dailyTokens: 100_000, enabled: true })

test("a direct chat starts with the agent's reach, and the agent's chat and task sessions resume with it", async () => {
  const f = fixture()
  const agent = f.agents.create(f.ws.id, { ...agentInput([f.web]), tools: ['Read', 'Edit'] })
  const sent: { sessionId: string; opts: SendOptions }[] = []
  const sessions = createAgentSessions({ ...f, send: async (sessionId, _text, opts) => void sent.push({ sessionId, opts }) })

  const chat = await sessions.start(agent.id, 'What does the checkout do?')
  expect(f.agents.get(agent.id)?.chatSessionId).toBe(chat)
  expect(sent[0]?.opts.newSession?.cwd).toBe(f.workspaces.dir(f.ws.id))
  expect(sent[0]?.opts.agent?.tools).toEqual(['Read', 'Edit'])
  expect(sent[0]?.opts.agent?.append).toContain('talking with you directly')

  const resumed = sessions.runFor(chat)
  expect(resumed?.judge('Edit', { file_path: `${f.app}/x.ts` }).behavior).toBe('deny')
  expect(resumed?.judge('Edit', { file_path: `${f.web}/x.ts` }).behavior).toBe('allow')

  f.agents.own('task-session', agent.id, 'task')
  expect(sessions.runFor('task-session')?.append).toContain('You work unattended')
  expect(sessions.runFor('some-other-session')).toBeUndefined()

  // A new chat replaces the agent's current one; the old one keeps the agent's reach, and so does a /clear.
  // The first message carries the composer's attachments, mode and pick.
  const image = { kind: 'image' as const, name: 'Image #1', mediaType: 'image/png', data: 'iVBORw0KGgo=' }
  const second = await sessions.start(agent.id, 'Another question', { attachments: [image], permissionMode: 'acceptEdits', model: 'opus', effort: 'high' })
  expect(f.agents.get(agent.id)?.chatSessionId).toBe(second)
  expect(sent[1]?.opts.attachments).toEqual([image])
  expect(sent[1]?.opts.newSession).toMatchObject({ model: 'opus', effort: 'high', permissionMode: 'acceptEdits' })
  // With no mode picked, a chat starts in the workspace's.
  f.workspaces.update(f.ws.id, { permissionMode: 'bypassPermissions' })
  await sessions.start(agent.id, 'And another')
  expect(sent[2]?.opts.newSession?.permissionMode).toBe('bypassPermissions')
  expect(sessions.runFor(chat)?.tools).toEqual(['Read', 'Edit'])
  sessions.observe(chat, { type: 'moved', sessionId: chat, to: 'cleared' })
  expect(sessions.runFor('cleared')?.append).toContain('talking with you directly')

  // Once the agent is gone its sessions cannot run at all, not even as plain chats.
  f.agents.remove(agent.id)
  expect(() => sessions.runFor(chat)).toThrow('was removed')
})

test('a turned-off agent cannot open a chat', async () => {
  const f = fixture()
  const agent = f.agents.create(f.ws.id, { ...agentInput([]), tools: ['Read'], enabled: false })
  const sessions = createAgentSessions({ ...f, send: async () => {} })
  await expect(sessions.start(agent.id, 'hi')).rejects.toThrow('turned off')
  f.agents.update(agent.id, { enabled: true, dailyTokens: 100 })
  f.agents.spend(agent.id, 100)
  await expect(sessions.start(agent.id, 'hi')).rejects.toThrow('used its tokens for today')
  expect(f.agents.get(agent.id)?.chatSessionId).toBeUndefined()
})

test('an agent turned off, or over its budget, cannot continue any of its sessions', () => {
  const f = fixture()
  const agent = f.agents.create(f.ws.id, { ...agentInput([]), tools: ['Read'], dailyTokens: 100 })
  const sessions = createAgentSessions({ ...f, send: async () => {} })
  f.agents.own('old-chat', agent.id, 'chat')
  expect(sessions.runFor('old-chat')).toBeDefined()
  f.agents.spend(agent.id, 100)
  expect(() => sessions.runFor('old-chat')).toThrow('used its tokens')
  f.agents.update(agent.id, { enabled: false, dailyTokens: 1000 })
  expect(() => sessions.runFor('old-chat')).toThrow('turned off')
})

test("/clear in the agent's current chat makes the new session its chat", async () => {
  const f = fixture()
  const agent = f.agents.create(f.ws.id, { ...agentInput([]), tools: ['Read'] })
  const sessions = createAgentSessions({ ...f, send: async () => {} })
  const chat = await sessions.start(agent.id, 'hi')
  sessions.observe(chat, { type: 'moved', sessionId: chat, to: 'after-clear' })
  expect(f.agents.get(agent.id)?.chatSessionId).toBe('after-clear')
})
