import type { AgentRun, SendOptions } from '../claude/runner'
import type { ItemStore } from '../workspace/items'
import type { WorkspaceStore } from '../workspace/store'
import { agentRun } from './brief'
import type { AgentStore } from './store'

/**
 * Sessions that belong to a workspace agent: its direct chat with Dwi, and
 * the run of each task it was given. Whatever starts or resumes one of them
 * (the queue, the chat composer, a reply typed into a task's chat) runs it
 * with the agent's tools, folders and policy, never as a plain chat.
 */
export function createAgentSessions({ workspaces, agents, items, send }: {
  workspaces: WorkspaceStore
  agents: AgentStore
  items: ItemStore
  send: (sessionId: string, text: string, opts: SendOptions) => Promise<void>
}) {
  return {
    /** The run options for a session that belongs to an agent, or undefined for any other session. */
    runFor(sessionId: string): AgentRun | undefined {
      const chat = agents.byChat(sessionId)
      const agent = chat ?? (() => {
        const task = items.bySession(sessionId)
        return task?.assignee ? agents.get(task.assignee) : undefined
      })()
      const ws = agent && workspaces.get(agent.workspaceId)
      return agent && ws ? agentRun(agent, ws, workspaces.dir(ws.id), chat ? 'chat' : 'task') : undefined
    },
    /** Opens the agent's direct chat with its first message; returns the new session id. */
    async start(agentId: string, text: string) {
      const agent = agents.get(agentId)
      const ws = agent && workspaces.get(agent.workspaceId)
      if (!agent || !ws) throw new Error('No agent with this id.')
      if (!agent.enabled) throw new Error('This agent is turned off.')
      if (agents.spentSince(agent.id, new Date().setHours(0, 0, 0, 0)) >= agent.dailyTokens)
        throw new Error(`${agent.name} used its tokens for today. Raise its daily budget to keep talking.`)
      const sessionId = crypto.randomUUID()
      const dir = workspaces.dir(ws.id)
      await send(sessionId, text, {
        newSession: { cwd: dir, model: agent.model, permissionMode: 'default' },
        agent: agentRun(agent, ws, dir, 'chat'),
      })
      agents.setChat(agentId, sessionId)
      return sessionId
    },
  }
}

/** Agent sessions as the runner and routes use them. */
export type AgentSessions = ReturnType<typeof createAgentSessions>
