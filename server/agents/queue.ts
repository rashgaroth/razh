import type { SendOptions, ServerEvent } from '../claude/runner'
import type { Settings } from '../workspace/db'
import type { Item, ItemStore } from '../workspace/items'
import type { WorkspaceStore } from '../workspace/store'
import { agentRun, taskPrompt } from './brief'
import type { Agent, AgentStore } from './store'

/**
 * Runs agent tasks in order, a few at a time. A task waits in line as
 * `queued`; while fewer than `concurrency` tasks run (or wait on Dwi's
 * approval, which still holds a Claude process), the oldest one whose agent
 * is on and under its daily token budget starts in a new session. A finished
 * run's process is stopped at once instead of idling for an hour.
 */

/** Runs at once unless changed on the page. Each is a full Claude Code process. */
export const DEFAULT_CONCURRENCY = 2
export const MAX_CONCURRENCY = 4

type Deps = {
  workspaces: WorkspaceStore
  agents: AgentStore
  items: ItemStore
  settings: Settings
  /** Starts the session (the runner's `send`). */
  send: (sessionId: string, text: string, opts: SendOptions) => Promise<void>
  /** Ends a session's run and frees its process. */
  stop: (sessionId: string) => void
  /** Whether a Claude run is open for the session. */
  isLive: (sessionId: string) => boolean
  notify: (title: string, body: string) => void
  /**
   * Hears a run end on its own (to review or failed) or stop to wait on Dwi's approval, with the task as it is
   * now. Stops by Dwi, Kill all or a removal are not reported: nobody needs telling, and waking a chat then would
   * start the very run they stopped.
   */
  onSettled?: (task: Item) => void
  now?: () => number
}

/** What the page shows about the queue. */
export type QueueState = { concurrency: number; paused: boolean; running: number; waiting: number; queued: number }

const startOfDay = (ms: number) => new Date(ms).setHours(0, 0, 0, 0)

export function createAgentQueue({ workspaces, agents, items, settings, send, stop, isLive, notify, onSettled, now = Date.now }: Deps) {
  // Runs that were going when RAZH last stopped cannot finish now.
  for (const t of items.withStatus(['running', 'waiting']))
    items.update(t.id, { status: 'failed', error: 'RAZH stopped before this task finished.', finishedAt: now() })

  const concurrency = () => settings.get('queue.concurrency', DEFAULT_CONCURRENCY)
  const paused = () => settings.get('queue.paused', false)

  /** Tokens left today for `agent`. */
  const tokensLeft = (agent: Agent) => agent.dailyTokens - agents.spentSince(agent.id, startOfDay(now()))

  function finish(task: Item, patch: Partial<Item>) {
    items.update(task.id, { finishedAt: now(), ...patch })
    // Deferred: the runner is still inside the event that ended the turn and re-arms its idle timer after it.
    if (task.sessionId) setTimeout(() => stop(task.sessionId!), 0)
    pump()
  }

  /** Finishes a run that ended on its own, and tells whoever listens. */
  function settle(task: Item, patch: Partial<Item>) {
    finish(task, patch)
    const latest = items.get(task.id)
    if (latest) onSettled?.(latest)
  }

  async function start(task: Item, agent: Agent) {
    const ws = workspaces.get(task.workspaceId)
    if (!ws) return
    const sessionId = crypto.randomUUID()
    const dir = workspaces.dir(ws.id)
    agents.own(sessionId, agent.id, 'task')
    items.update(task.id, { status: 'running', sessionId, error: undefined, finishedAt: undefined, costUsd: undefined, tokens: undefined })
    try {
      await send(sessionId, taskPrompt(task, agent, ws, dir), {
        newSession: { cwd: dir, model: agent.model, permissionMode: task.permissionMode ?? ws.permissionMode },
        agent: agentRun(agent, ws, dir),
      })
    } catch (err) {
      settle({ ...task, sessionId }, { status: 'failed', error: err instanceof Error ? err.message : String(err) })
    }
  }

  /** Starts queued tasks while there is room. */
  function pump() {
    if (paused()) return
    let busy = items.withStatus(['running', 'waiting']).length
    for (const task of items.withStatus(['queued'])) {
      if (busy >= concurrency()) return
      const agent = task.assignee ? agents.get(task.assignee) : undefined
      if (!agent) {
        items.update(task.id, { status: 'open', error: 'No agent is assigned to this task.' })
        continue
      }
      if (!agent.enabled) continue
      if (tokensLeft(agent) <= 0) {
        const error = `${agent.name} used its daily token budget; this task starts tomorrow.`
        if (task.error !== error) items.update(task.id, { error })
        continue
      }
      busy++
      void start(task, agent)
    }
  }

  return {
    pump,
    /** Puts an agent's task in line. */
    enqueue(taskId: string) {
      const task = items.get(taskId)
      if (!task || task.kind !== 'task') throw new Error('No task with this id.')
      if (!task.assignee || !agents.get(task.assignee)) throw new Error('Assign the task to an agent first.')
      if (task.status === 'running' || task.status === 'waiting') return task
      items.update(taskId, { status: 'queued', error: undefined })
      pump()
      return items.get(taskId)!
    },
    /**
     * Stops everything a workspace has going, before its folder is removed: its
     * queued tasks leave the line first, so a run stopped here cannot start one
     * of them, then every session of its agents (task runs and chats) ends now.
     */
    dropWorkspace(workspaceId: string) {
      const own = items.list(workspaceId).filter((t) => t.kind === 'task')
      for (const t of own) if (t.status === 'queued') items.update(t.id, { status: 'open' })
      for (const t of own)
        if (t.status === 'running' || t.status === 'waiting') items.update(t.id, { status: 'cancelled', error: 'The workspace was deleted.', finishedAt: now() })
      for (const id of agents.sessions({ workspaceId })) stop(id)
      pump()
    },
    /** Stops an agent's runs and chats and frees its tasks, before it is removed. */
    dropAgent(agentId: string) {
      const own = items.withStatus(['queued', 'running', 'waiting']).filter((t) => t.assignee === agentId)
      for (const t of own) items.update(t.id, { status: 'cancelled', error: 'The agent was removed.', finishedAt: now() })
      for (const id of agents.sessions({ agentId })) stop(id)
      items.unassign(agentId)
      pump()
    },
    /** Takes a task out of line, or stops its run; `reason` says who stopped it. */
    cancel(taskId: string, reason = 'Stopped by Dwi.') {
      const task = items.get(taskId)
      if (!task) return
      if (task.status === 'running' || task.status === 'waiting') return finish(task, { status: 'cancelled', error: reason })
      if (task.status === 'queued') items.update(taskId, { status: 'open' })
    },
    /** Stops every agent run, direct chats included, and pauses the queue, so nothing new starts until it is resumed. */
    killAll() {
      settings.set('queue.paused', true)
      const live = items.withStatus(['running', 'waiting'])
      for (const task of live) finish(task, { status: 'cancelled', error: 'Stopped by Kill all.' })
      // Chats and task sessions Dwi resumed after a run run outside the task's status; stop every agent session.
      for (const id of agents.sessions()) stop(id)
      return live.length
    },
    resume() {
      settings.set('queue.paused', false)
      pump()
    },
    setConcurrency(n: number) {
      settings.set('queue.concurrency', Math.max(1, Math.min(MAX_CONCURRENCY, Math.round(n))))
      pump()
    },
    state(): QueueState {
      return {
        concurrency: concurrency(),
        paused: paused(),
        running: items.withStatus(['running']).length,
        waiting: items.withStatus(['waiting']).length,
        queued: items.withStatus(['queued']).length,
      }
    },
    /** Tokens each agent of a workspace used today, for the agents list. */
    usedToday: (agent: Agent) => agent.dailyTokens - tokensLeft(agent),
    /** Follows the runs the queue started; every runner event passes through here. */
    observe(sessionId: string, event: ServerEvent) {
      // `/clear` in a task's chat: the run goes on under a new id, and so does the task.
      if (event.type === 'moved') {
        const moved = items.bySession(sessionId)
        if (moved) items.update(moved.id, { sessionId: event.to })
        return
      }
      if (event.type !== 'turn-end' && event.type !== 'status') return
      const task = items.bySession(sessionId)
      // Every turn an agent takes counts against its budget, in any session it owns: task runs, replies Dwi types
      // into them, its chats, and what they continue in after /clear.
      if (event.type === 'turn-end' && event.tokens) {
        const owner = agents.owner(sessionId)?.agentId ?? task?.assignee
        if (owner) agents.spend(owner, event.tokens, now())
      }
      if (!task || (task.status !== 'running' && task.status !== 'waiting')) return
      const agent = task.assignee ? agents.get(task.assignee) : undefined
      const who = agent?.name ?? 'Agent'
      if (event.type === 'turn-end') {
        const ok = !event.isError
        notify(who, ok ? `Finished: ${task.title}` : `Failed: ${task.title}`)
        return settle(task, {
          status: ok ? 'review' : 'failed',
          costUsd: event.costUsd,
          tokens: event.tokens,
          error: ok ? undefined : event.result || 'The run ended with an error.',
        })
      }
      if (event.status === 'error') return settle(task, { status: 'failed', error: event.error ?? 'The run stopped.' })
      // A turn that ends normally reports turn-end first and the task has left `running` by now. Otherwise idle means
      // the process exited without a result, and the task would hold a slot forever, unless the run is still there:
      // Remote Control reports idle on a live run, and /clear reports it for the old id just before `moved`, so this
      // looks once that has been handled.
      if (event.status === 'idle') {
        setTimeout(() => {
          const latest = items.get(task.id)
          if (latest?.sessionId === sessionId && (latest.status === 'running' || latest.status === 'waiting') && !isLive(sessionId))
            settle(latest, { status: 'failed', error: 'The run stopped before it finished.' })
        }, 0)
        return
      }
      if (event.status === 'waiting' && task.status === 'running') {
        const waiting = items.update(task.id, { status: 'waiting' })
        notify(who, `Needs your approval: ${task.title}`)
        if (waiting) onSettled?.(waiting)
      }
      if (event.status === 'running' && task.status === 'waiting') items.update(task.id, { status: 'running' })
    },
  }
}

/** The queue as the routes and the inbox use it. */
export type AgentQueue = ReturnType<typeof createAgentQueue>
