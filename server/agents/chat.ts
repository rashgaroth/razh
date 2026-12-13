import type { McpSdkServerConfigWithInstance, PermissionMode } from '@anthropic-ai/claude-agent-sdk'
import type { AgentRun, Attachment, Effort, SendOptions, ServerEvent } from '../claude/runner'
import type { Workspace, WorkspaceStore } from '../workspace/store'
import { agentRun } from './brief'
import type { Agent, AgentStore } from './store'

/**
 * Sessions that belong to a workspace agent: its direct chat with Dwi, and
 * the run of each task it was given. Whatever starts or resumes one of them
 * (the queue, the chat composer, a reply typed into a task's chat) runs it
 * with the agent's tools, folders and policy, never as a plain chat.
 */
export function createAgentSessions({
  workspaces,
  agents,
  send,
  teamTools,
}: {
  workspaces: WorkspaceStore
  agents: AgentStore
  send: (sessionId: string, text: string, opts: SendOptions) => Promise<void>
  /** The team MCP server a chat of `lead` leads with. */
  teamTools?: (chatSessionId: string, lead: Agent, ws: Workspace) => McpSdkServerConfigWithInstance
}) {
  /** A session's run options: a task run's, or a chat's with its team and team tools. */
  function runOf(sessionId: string, agent: Agent, ws: Workspace, kind: 'chat' | 'task'): AgentRun {
    const dir = workspaces.dir(ws.id)
    if (kind === 'task') return agentRun(agent, ws, dir)
    const tools = teamTools?.(sessionId, agent, ws)
    return agentRun(agent, ws, dir, 'chat', { team: agents.list(ws.id), mcp: tools && { team: tools } })
  }

  /** An agent turned off, or over today's budget, takes no new turn: not in a new chat, nor in any session it owns. */
  function refuseIfSpent(agent: Agent) {
    if (!agent.enabled) throw new Error(`${agent.name} is turned off.`)
    if (agents.spentSince(agent.id, new Date().setHours(0, 0, 0, 0)) >= agent.dailyTokens)
      throw new Error(`${agent.name} used its tokens for today. Raise its daily budget to keep talking.`)
  }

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
      refuseIfSpent(agent)
      return runOf(sessionId, agent, ws, owner.kind)
    },
    /** Follows `/clear`: the session it continues in belongs to the same agent. */
    observe(sessionId: string, event: ServerEvent) {
      if (event.type !== 'moved') return
      const owner = agents.owner(sessionId)
      if (!owner) return
      agents.own(event.to, owner.agentId, owner.kind)
      // The agent's current chat continues under the new id, so the Chat tab opens on it.
      if (owner.kind === 'chat' && agents.get(owner.agentId)?.chatSessionId === sessionId) agents.setChat(owner.agentId, event.to)
    },
    /**
     * Opens the agent's direct chat with its first message, which may carry
     * attachments and the mode, model or effort picked in the composer;
     * returns the new session id.
     */
    async start(agentId: string, text: string, opts: { attachments?: Attachment[]; permissionMode?: PermissionMode; model?: string; effort?: Effort } = {}) {
      const agent = agents.get(agentId)
      const ws = agent && workspaces.get(agent.workspaceId)
      if (!agent || !ws) throw new Error('No agent with this id.')
      refuseIfSpent(agent)
      const sessionId = crypto.randomUUID()
      const dir = workspaces.dir(ws.id)
      agents.own(sessionId, agent.id, 'chat')
      await send(sessionId, text, {
        attachments: opts.attachments,
        newSession: { cwd: dir, model: opts.model ?? agent.model, effort: opts.effort, permissionMode: opts.permissionMode ?? ws.permissionMode },
        agent: runOf(sessionId, agent, ws, 'chat'),
      })
      agents.setChat(agentId, sessionId)
      return sessionId
    },
  }
}

/** Agent sessions as the runner and routes use them. */
export type AgentSessions = ReturnType<typeof createAgentSessions>
