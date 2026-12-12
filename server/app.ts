import { createLimits } from './account/limits'
import { createContextScanner } from './claude/context'
import { createRunner } from './claude/runner'
import { createCodexRpc } from './codex/rpc'
import { createCodexRunner } from './codex/runner'
import { createCodexThreads } from './codex/threads'
import { PORT, VITE_PORT } from './config'
import { createGuard } from './core/guard'
import { broadcast, publish, publishTerm } from './events'
import { createFolderTags } from './fs/tags'
import { notify } from './schedule/notify'
import { createScheduler } from './schedule/scheduler'
import { createScheduleStore } from './schedule/store'
import { schedulerTools } from './schedule/tools'
import { createTerminals } from './term/pty'
import { createTodoStore } from './todos/store'
import { todoTools } from './todos/tools'
import { createCodexIndexer } from './usage/codexIndexer'
import { createIndexer } from './usage/indexer'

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

// Every Claude run here reports to the scheduler too (it follows the runs it started), and gets the @Scheduler and @Todos tools.
export const runner = createRunner(
  (sessionId, event) => {
    publish(sessionId, event)
    scheduler.observe(sessionId, event)
  },
  undefined,
  (sessionId, cwd) => ({ scheduler: schedulerTools(schedules, scheduler, sessionId, cwd), todos: todoTools(todos, sessionId) }),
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
