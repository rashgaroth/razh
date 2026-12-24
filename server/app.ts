import { createLimits } from './account/limits'
import { createAgentSessions } from './agents/chat'
import { createAgentQueue } from './agents/queue'
import { createTeam } from './agents/team'
import { createAgentStore } from './agents/store'
import { createContextScanner } from './claude/context'
import { createRunner } from './claude/runner'
import { readSessionMessages } from './claude/sessions'
import { createCodexRpc } from './codex/rpc'
import { createCodexRunner } from './codex/runner'
import { createCodexThreads } from './codex/threads'
import { PORT, VITE_PORT } from './config'
import { createGuard } from './core/guard'
import { broadcast, publish, publishTerm } from './events'
import { createFolderTags } from './fs/tags'
import { createPipeline } from './inbox/pipeline'
import { createSimulatedSource } from './inbox/source'
import { createInboxStore } from './inbox/store'
import { createWhatsApp } from './inbox/whatsapp'
import { notify } from './schedule/notify'
import { createScheduler } from './schedule/scheduler'
import { createScheduleStore } from './schedule/store'
import { schedulerTools } from './schedule/tools'
import { createTerminals } from './term/pty'
import { createTodoStore } from './todos/store'
import { todoTools } from './todos/tools'
import { createCodexIndexer } from './usage/codexIndexer'
import { createIndexer } from './usage/indexer'
import { createWork } from './usage/work'
import { createSettings, openWorkspaceDb } from './workspace/db'
import { createGuideWriter } from './workspace/guide'
import { createItemStore } from './workspace/items'
import { createWorkspaceStore } from './workspace/store'

/**
 * Composition root: the services one server process shares, created once.
 * Routes and the socket handler import them from here; nothing here knows HTTP.
 */

export const guard = createGuard([PORT, VITE_PORT])

/** Finder-style color tags on project folders. */
export const folderTags = createFolderTags()

export const usage = createIndexer()
const codexUsage = createCodexIndexer(usage.db)
void usage.run().then(() => codexUsage.run())

/** Prompts sent from RAZH and the time spent watching it, for the Work part of Analytics. */
export const work = createWork(usage.db)

/** Re-indexes appended transcript bytes at most every 10s; an incremental pass takes milliseconds. */
export async function freshUsage() {
  if (!usage.progress.lastRun || Date.now() - usage.progress.lastRun > 10_000) {
    await usage.run()
    await codexUsage.run()
  }
}

/** Schedules on disk; every change tells open tabs to refetch. */
export const schedules = createScheduleStore(undefined, () => broadcast({ type: 'schedules' }))

/** Each session's interactive shell, for the Terminal tab. */
export const terminals = createTerminals(publishTerm)

/** Each chat's to-do note; a change tells open tabs which session's note to refetch. */
export const todos = createTodoStore(undefined, (sessionId) => broadcast({ type: 'todos', sessionId }))

// Where each session went after /clear: a run's in-process tools keep the id it started with.
// ponytail: never pruned; one short entry per /clear for the life of the process.
const moves = new Map<string, string>()
const movedTo = (sessionId: string): string => {
  let id = sessionId
  for (let hops = 0; moves.has(id) && hops < 100; hops++) id = moves.get(id)!
  return id
}

// Every Claude run here reports to the scheduler and the agent queue too (each follows the runs it started), and gets the @Scheduler and @Todos tools.
export const runner = createRunner(
  (sessionId, event) => {
    publish(sessionId, event)
    scheduler.observe(sessionId, event)
    agentQueue.observe(sessionId, event)
    agentSessions.observe(sessionId, event)
    team.observe(sessionId, event)
    if (event.type === 'moved') {
      moves.set(sessionId, event.to)
      todos.move(sessionId, event.to)
    }
  },
  undefined,
  (sessionId, cwd) => ({ scheduler: schedulerTools(schedules, scheduler, sessionId, cwd), todos: todoTools(todos, () => movedTo(sessionId)) }),
  (sessionId) => agentSessions.runFor(sessionId),
)

/** Fires schedules into new sessions; `index.ts` starts its clock. */
export const scheduler = createScheduler({ store: schedules, send: runner.send, isLive: (id) => id in runner.statuses(), notify })
// Codex starts on first use, so a Mac without Codex still runs the Claude side. The shared
// app-server serves listing, history and models; each running thread gets its own (see codex/runner.ts).
const codexRpc = createCodexRpc()
export const codex = createCodexRunner(() => createCodexRpc(), publish)
export const contextScanner = createContextScanner()
export const codexThreads = createCodexThreads(codexRpc)
export const limits = createLimits(codexRpc)
export const runners = { claude: runner, codex }

/**
 * Runs a restart would cut off: running or waiting on the user, Claude's and
 * Codex's, plus any run a phone is attached to over Remote Control, even idle.
 */
export const busyCount = () => {
  const remote = runner.flags()
  return Object.entries({ ...runner.statuses(), ...codex.statuses() }).filter(([id, s]) => s === 'running' || s === 'waiting' || remote[id]?.remote).length
}

// Workspaces: their agents, notes and tasks, and the inbox, in one SQLite file. Every write tells open tabs which workspace changed.
const workspaceDb = openWorkspaceDb()
const changed = (workspaceId: string) => broadcast({ type: 'workspace', workspaceId })
export const workspaces = createWorkspaceStore(workspaceDb, undefined, changed)
export const agents = createAgentStore(workspaceDb, changed)
export const items = createItemStore(workspaceDb, changed)
export const inbox = createInboxStore(workspaceDb, undefined, changed)
/** Writes workspace CLAUDE.md files, one at a time. */
export const guides = createGuideWriter(workspaces)

/** Agent tasks in line; `index.ts` starts it. A stopped run is reported idle so open chats stop showing it running. */
export const agentQueue = createAgentQueue({
  workspaces,
  agents,
  items,
  settings: createSettings(workspaceDb),
  send: runner.send,
  stop: (sessionId) => {
    runner.stop(sessionId)
    publish(sessionId, { type: 'status', sessionId, status: 'idle' })
  },
  isLive: (sessionId) => sessionId in runner.statuses(),
  notify,
  onSettled: (task) => void team.settled(task),
})

/** What an agent's chat leads with: handing out tasks to the workspace's agents and hearing how they went. */
export const team = createTeam({
  workspaces,
  agents,
  items,
  enqueue: (taskId) => void agentQueue.enqueue(taskId),
  cancel: (taskId, reason) => agentQueue.cancel(taskId, reason),
  modeOf: runner.modeOf,
  readMessages: readSessionMessages,
  send: (sessionId, text) => runner.send(sessionId, text, {}),
})

/** Agents' direct chats, and the agent behind any session it owns. */
export const agentSessions = createAgentSessions({ workspaces, agents, send: runner.send, teamTools: team.tools })

/** Test messages typed on the Inbox tab. */
export const simulatedInbox = createSimulatedSource()
/** WhatsApp groups some workspace listens to. */
export const whatsapp = createWhatsApp({
  listening: (chatId) => workspaces.byGroup(chatId).length > 0,
  onChange: () => broadcast({ type: 'whatsapp' }),
})
/** Sorts inbox messages into tasks, notes and follow-ups; `index.ts` starts it. */
export const pipeline = createPipeline({
  workspaces,
  agents,
  items,
  inbox,
  sources: [simulatedInbox, whatsapp],
  enqueue: (taskId) => void agentQueue.enqueue(taskId),
  notify,
})
