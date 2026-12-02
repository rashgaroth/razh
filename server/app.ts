import { createLimits } from './account/limits'
import { createContextScanner } from './claude/context'
import { createRunner } from './claude/runner'
import { endStray, strays } from './claude/sessions'
import { createCodexRpc } from './codex/rpc'
import { createCodexRunner } from './codex/runner'
import { createCodexThreads } from './codex/threads'
import { PORT, VITE_PORT } from './config'
import { createGuard } from './core/guard'
import { publish } from './events'
import { createCodexIndexer } from './usage/codexIndexer'
import { createIndexer } from './usage/indexer'

/**
 * Composition root: the services one server process shares, created once.
 * Routes and the socket handler import them from here; nothing here knows HTTP.
 */

export const guard = createGuard([PORT, VITE_PORT])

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

export const runner = createRunner(publish)
// Codex starts on first use, so a Mac without Codex still runs the Claude side. The shared
// app-server serves listing, history and models; each running thread gets its own (see codex/runner.ts).
const codexRpc = createCodexRpc()
export const codex = createCodexRunner(() => createCodexRpc(), publish)
export const contextScanner = createContextScanner()
export const codexThreads = createCodexThreads(codexRpc)
export const limits = createLimits(codexRpc)
export const runners = { claude: runner, codex }

/** Every session running or waiting on the user here, Claude's and Codex's. */
export const busyCount = () =>
  Object.values({ ...runner.statuses(), ...codex.statuses() }).filter((s) => s === 'running' || s === 'waiting').length

/**
 * Ends idle runs this server lost track of in a reload, and returns the rest.
 * A busy one is left to finish its turn; it is ended once idle, or when its
 * session is sent to again.
 */
export async function reapStrays() {
  const tracked = runner.statuses()
  const all = (await strays()).filter((s) => !tracked[s.sessionId])
  await Promise.all(all.filter((s) => !s.busy).map((s) => endStray(s.pid)))
  return all.filter((s) => s.busy)
}
