import type { AgentRun, SendOptions, ServerEvent } from '../claude/runner'
import type { WorkspaceStore } from '../workspace/store'
import { agentRun } from './brief'
import type { AgentStore } from './store'

/**
 * Sessions that belong to a workspace agent: its direct chat with Dwi, and
 * the run of each task it was given. Whatever starts or resumes one of them
 * (the queue, the chat composer, a reply typed into a task's chat) runs it
 * with the agent's tools, folders and policy, never as a plain chat.
 */
export function createAgentSessions({ workspaces, agents, send }: {
  workspaces: WorkspaceStore
  agents: AgentStore
  send: (sessionId: string, text: string, opts: SendOptions) => Promise<void>
}) {
  return {
    /**
     * The run options for a session that belongs to an agent, or undefined for
     * any other session. Throws for a session whose agent or workspace is gone:
     * it stays readable but never runs again, least of all as a plain chat.
     */
    runFor(sessionId: string): AgentRun | undefined {
      const owner = agents.owner(sessionId)
      if (!owner) return undefined
      const agent = agents.get(owner.agentId)
      const ws = agent && workspaces.get(agent.workspaceId)
      if (!agent || !ws) throw new Error('The agent this chat belongs to was removed, so it cannot continue.')
      return agentRun(agent, ws, workspaces.dir(ws.id), owner.kind)
    },
    /** Follows `/clear`: the session it continues in belongs to the same agent. */
    observe(sessionId: string, event: ServerEvent) {
      if (event.type !== 'moved') return
      const owner = agents.owner(sessionId)
      if (owner) agents.own(event.to, owner.agentId, owner.kind)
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
      agents.own(sessionId, agent.id, 'chat')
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
