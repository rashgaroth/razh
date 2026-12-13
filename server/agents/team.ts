import { createSdkMcpServer, tool, type McpSdkServerConfigWithInstance, type PermissionMode } from '@anthropic-ai/claude-agent-sdk'
import { readFileSync, statSync } from 'node:fs'
import { extname, resolve } from 'node:path'
import { z } from 'zod'
import type { ServerEvent } from '../claude/runner'
import type { Item, ItemStatus, ItemStore } from '../workspace/items'
import { AGENT_MODES, type AgentMode, type Workspace, type WorkspaceStore } from '../workspace/store'
import { expandHome, within } from './reach'
import type { Agent, AgentStore } from './store'

/**
 * An agent's direct chat leads the workspace's agents the way a person would:
 * it hands work out as tasks (to itself or to another agent), follows them,
 * and tells Dwi in plain words how they went. The chat changes nothing
 * itself. This module holds that work and the `team` MCP server the chat
 * gets; each task run reports back to the chat that asked for it.
 */

/** The team tools, as the chat's run and its judge name them. */
export const TEAM_TOOLS = ['assign_task', 'list_tasks', 'task_report', 'stop_task', 'share_image'].map((t) => `mcp__team__${t}`)

/** Images a chat may share: the raster types the image store serves. */
const IMAGE_TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' }
/** Largest image a chat may share, in bytes. */
export const MAX_SHARED_IMAGE = 5 * 1024 * 1024

/** How a report names the state a run reached. */
const SETTLED: Partial<Record<ItemStatus, string>> = { review: 'finished', failed: 'failed', waiting: 'waiting for approval' }

/** A chat's word for a task's status. */
const describe = (t: Item, agents: AgentStore) => ({
  id: t.id,
  title: t.title,
  agent: (t.assignee && agents.get(t.assignee)?.name) ?? 'nobody',
  status: t.status,
  updated: new Date(t.updatedAt).toISOString(),
  ...(t.error && { error: t.error }),
})

type Message = { type: string; content: { type: string; text?: unknown }[] }

/** The text of a run's last reply: its summary of what it did. */
export function finalReply(messages: Message[]) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]!
    if (m.type !== 'assistant') continue
    const text = m.content
      .filter((b) => b.type === 'text' && typeof b.text === 'string')
      .map((b) => b.text as string)
      .join('\n')
      .trim()
    if (text) return text
  }
  return undefined
}

/** The opening tag of an automatic update in a chat; the page draws it as a line, not as Dwi's message. */
export const UPDATE_TAG = '<team-update'

/** The turn a chat gets when a task it handed out settles. */
export function updateText(task: Item, agentName: string) {
  const attr = (s: string) => s.replace(/["<>]/g, "'")
  return [
    `${UPDATE_TAG} task="${task.id}" agent="${attr(agentName)}" status="${task.status}">${attr(task.title)}</team-update>`,
    `This is an automatic update, not a message from Dwi: the task is ${SETTLED[task.status] ?? task.status}. Read it with task_report, then tell Dwi in a few plain sentences what happened and what, if anything, Dwi has to do.`,
  ].join('\n')
}

export function createTeam({
  workspaces,
  agents,
  items,
  enqueue,
  cancel,
  modeOf,
  readMessages,
  send,
}: {
  workspaces: WorkspaceStore
  agents: AgentStore
  items: ItemStore
  enqueue: (taskId: string) => void
  cancel: (taskId: string, reason: string) => void
  /** The mode a session runs in now. */
  modeOf: (sessionId: string) => PermissionMode | undefined
  /** A session's transcript, oldest first. */
  readMessages: (sessionId: string) => Promise<Message[]>
  /** Gives a chat a turn; rejects when its agent may not take one (turned off, over budget, removed). */
  send: (sessionId: string, text: string) => Promise<void>
}) {
  const teamOf = (ws: Workspace) => agents.list(ws.id)
  const taskIn = (ws: Workspace, id: string) => {
    const t = items.get(id)
    return t && t.workspaceId === ws.id && t.kind === 'task' ? t : undefined
  }

  /** Hands a task to an agent of the workspace, by name; the run starts in the chat's mode and reports to it. */
  function assign(chatSessionId: string, lead: Agent, ws: Workspace, input: { title: string; brief: string; agent?: string }) {
    const name = input.agent?.trim().toLowerCase()
    const to = name ? teamOf(ws).find((a) => a.name.toLowerCase() === name) : lead
    if (!to)
      throw new Error(
        `No agent named "${input.agent}" here. The team: ${teamOf(ws)
          .map((a) => a.name)
          .join(', ')}.`,
      )
    if (!to.enabled) throw new Error(`${to.name} is turned off; Dwi can turn it on in the Agents tab.`)
    const title = input.title.trim().slice(0, 200)
    if (!title) throw new Error('A task needs a title.')
    const mode = modeOf(chatSessionId)
    const task = items.create(ws.id, {
      kind: 'task',
      title,
      body: input.brief.trim(),
      assignee: to.id,
      requestedBy: chatSessionId,
      permissionMode: AGENT_MODES.includes(mode as AgentMode) ? (mode as AgentMode) : undefined,
    })
    enqueue(task.id)
    return items.get(task.id) ?? task
  }

  /** What a task's run came to: its state and its final reply. */
  async function report(ws: Workspace, taskId: string) {
    const t = taskIn(ws, taskId)
    if (!t) throw new Error('No task with this id here. Call list_tasks for the ids.')
    const reply = t.sessionId ? finalReply(await readMessages(t.sessionId).catch(() => [])) : undefined
    return { ...describe(t, agents), ...(t.costUsd !== undefined && { costUsd: t.costUsd }), finalReply: reply ?? 'The run has not replied yet.' }
  }

  /** Reads an image inside the workspace's folders for the chat to show Dwi. */
  function imageAt(ws: Workspace, path: string) {
    const dir = workspaces.dir(ws.id)
    const full = resolve(dir, expandHome(path.trim()))
    if (![...ws.folders, dir].some((root) => within(full, root))) throw new Error('Only images inside the workspace folders can be shared.')
    const mediaType = IMAGE_TYPES[extname(full).toLowerCase()]
    if (!mediaType) throw new Error('Only PNG, JPEG, GIF and WebP images can be shared.')
    const size = statSync(full, { throwIfNoEntry: false })?.size
    if (size === undefined) throw new Error(`No file at ${full}.`)
    if (size > MAX_SHARED_IMAGE) throw new Error('This image is over 5 MB.')
    return { mediaType, data: readFileSync(full).toString('base64') }
  }

  /** Tells the chat that handed `task` out how its run settled. Never throws: a chat that cannot answer stays quiet. */
  async function settled(task: Item) {
    if (!task.requestedBy || !SETTLED[task.status]) return
    const agent = task.assignee ? agents.get(task.assignee) : undefined
    await send(task.requestedBy, updateText(task, agent?.name ?? 'An agent')).catch(() => {})
  }

  const reply = (data: unknown) => ({ content: [{ type: 'text' as const, text: typeof data === 'string' ? data : JSON.stringify(data, null, 2) }] })
  const failure = (err: unknown) => ({ content: [{ type: 'text' as const, text: err instanceof Error ? err.message : String(err) }], isError: true })
  const guard =
    <A>(fn: (a: A) => unknown) =>
    async (a: A) => {
      try {
        const out = await fn(a)
        return out && typeof out === 'object' && 'content' in out ? (out as ReturnType<typeof reply>) : reply(out)
      } catch (err) {
        return failure(err)
      }
    }

  /** The `team` MCP server for one chat of `lead`. */
  function tools(chatSessionId: string, lead: Agent, ws: Workspace): McpSdkServerConfigWithInstance {
    return createSdkMcpServer({
      name: 'team',
      alwaysLoad: true,
      tools: [
        tool(
          'assign_task',
          'Hands a piece of work to an agent of this workspace as a task. It runs on its own, in a new session, and you get an automatic update when it finishes, fails or waits for approval. Write the brief for an agent that cannot see this chat: what to do, why, what done looks like, and what Dwi already decided.',
          {
            title: z.string().describe('Short task title, like an issue title.'),
            brief: z.string().describe('Self-contained instructions for the agent.'),
            agent: z.string().optional().describe('Name of the agent to give it to. Defaults to you.'),
          },
          guard((a) => {
            const t = assign(chatSessionId, lead, ws, a)
            return { assigned: describe(t, agents) }
          }),
        ),
        tool(
          'list_tasks',
          "Lists this workspace's tasks with their agent and status.",
          { active: z.boolean().optional().describe('Only tasks queued, running or waiting for approval.') },
          guard(({ active }) =>
            items
              .list(ws.id)
              .filter((t) => t.kind === 'task' && (!active || ['queued', 'running', 'waiting'].includes(t.status)))
              .slice(0, 50)
              .map((t) => describe(t, agents)),
          ),
          { annotations: { readOnlyHint: true } },
        ),
        tool(
          'task_report',
          "Reads how a task's run went: its status, any error, and the run's final reply.",
          { taskId: z.string() },
          guard(({ taskId }) => report(ws, taskId)),
          {
            annotations: { readOnlyHint: true },
          },
        ),
        tool(
          'stop_task',
          'Stops a running task, or takes a queued one out of line. Use it only when Dwi asks or the work is no longer wanted.',
          { taskId: z.string() },
          guard(({ taskId }) => {
            if (!taskIn(ws, taskId)) throw new Error('No task with this id here.')
            cancel(taskId, `Stopped by ${lead.name}.`)
            return { stopped: describe(items.get(taskId)!, agents) }
          }),
        ),
        tool(
          'share_image',
          'Shows Dwi an image file from the workspace folders in this chat, such as a screenshot a run saved. Dwi sees only images you share and text you write.',
          { path: z.string().describe('Absolute path, or relative to the workspace folder.') },
          guard(({ path }) => {
            const img = imageAt(ws, path)
            return { content: [{ type: 'image' as const, data: img.data, mimeType: img.mediaType }] }
          }),
          { annotations: { readOnlyHint: true } },
        ),
      ],
    })
  }

  /** Follows `/clear` in a chat: the tasks it handed out report to the session it continues in. */
  function observe(sessionId: string, event: ServerEvent) {
    if (event.type === 'moved') items.moveRequester(sessionId, event.to)
  }

  return { assign, report, imageAt, settled, tools, observe }
}

/** The team as the chat sessions and the queue use it. */
export type Team = ReturnType<typeof createTeam>
