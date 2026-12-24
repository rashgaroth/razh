/**
 * Subagents a Claude run spawns (the Task/Agent tool), folded from the CLI's
 * `task_*` system messages into one list per run, so the chat can show a tab
 * per agent and what it is doing. Shells and workflows are tasks too; the
 * Terminal tab covers shells, so only agents are kept.
 */

/** One subagent of a run, as its tab shows it. */
export type SubAgent = {
  /** The task id; also the id of its transcript (`subagents/agent-<id>.jsonl`). */
  id: string
  /** The Agent tool call that started it. */
  toolUseId?: string
  /** Its subagent type, e.g. Explore or Plan. */
  type?: string
  /** What it was asked to do, as the caller named it. */
  description: string
  /** What it is doing now, in the present tense, from its latest progress. */
  activity?: string
  /** The CLI's short summary of its work so far (`agentProgressSummaries`). */
  summary?: string
  status: 'running' | 'completed' | 'failed' | 'stopped'
  startedAt: number
  endedAt?: number
  lastTool?: string
  toolUses: number
  tokens: number
}

/** The fields of the `task_*` messages this module reads (see the SDK's SDKTask*Message types). */
type TaskMessage = {
  subtype?: string
  task_id?: string
  tool_use_id?: string
  task_type?: string
  subagent_type?: string
  description?: string
  summary?: string
  last_tool_name?: string
  status?: string | null
  usage?: { total_tokens?: number; tool_uses?: number }
  patch?: { status?: string; description?: string; end_time?: number }
}

const ENDED: Record<string, SubAgent['status'] | undefined> = { completed: 'completed', failed: 'failed', killed: 'stopped', stopped: 'stopped' }

/**
 * The list after one message: a started agent joins it, progress updates it,
 * an update or notification settles it. Messages about other tasks, or about
 * agents the list never saw start, leave the list as it was (same array).
 */
export function applyTask(list: SubAgent[], msg: TaskMessage, now = Date.now()): SubAgent[] {
  const id = msg.task_id
  if (!id) return list
  if (msg.subtype === 'task_started') {
    if (msg.task_type ? msg.task_type !== 'local_agent' : !msg.subagent_type) return list
    if (list.some((a) => a.id === id)) return list
    return [
      ...list,
      { id, toolUseId: msg.tool_use_id, type: msg.subagent_type, description: msg.description ?? 'Agent', status: 'running', startedAt: now, toolUses: 0, tokens: 0 },
    ]
  }
  const i = list.findIndex((a) => a.id === id)
  if (i === -1) return list
  const a = list[i]
  let next: SubAgent | undefined
  if (msg.subtype === 'task_progress') {
    next = {
      ...a,
      activity: msg.description ?? a.activity,
      summary: msg.summary ?? a.summary,
      lastTool: msg.last_tool_name ?? a.lastTool,
      toolUses: msg.usage?.tool_uses ?? a.toolUses,
      tokens: msg.usage?.total_tokens ?? a.tokens,
    }
  } else if (msg.subtype === 'task_updated' || msg.subtype === 'task_notification') {
    const ended = ENDED[(msg.subtype === 'task_updated' ? msg.patch?.status : msg.status) ?? '']
    next = {
      ...a,
      ...(ended && { status: ended, endedAt: a.endedAt ?? msg.patch?.end_time ?? now }),
      ...(msg.subtype === 'task_notification' && msg.summary && { summary: msg.summary }),
      ...(msg.usage?.total_tokens !== undefined && { tokens: msg.usage.total_tokens }),
    }
  }
  return next ? list.map((x, j) => (j === i ? next : x)) : list
}

/** The list a new prompt starts with: finished agents leave, ones still running in the background stay. */
export const keepRunning = (list: SubAgent[]) => (list.some((a) => a.status !== 'running') ? list.filter((a) => a.status === 'running') : list)
