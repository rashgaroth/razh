import type { Query } from '@anthropic-ai/claude-agent-sdk'
import { forgetCommands } from '../claude/cli'
import { closeAllProbes } from './mcp'

/** Raised when the run is in a turn; the reload waits for the user to ask again once it ends. */
export class BusyError extends Error {}

/** A session's live run, as far as a reload needs it. */
export type LiveRun = { q: Query; busy: boolean; remote: boolean; stop: () => void }

const BUSY = 'This session is working. Reload once its turn ends.'

/**
 * Re-reads skills, plugins and MCP servers from disk for one session. Cached
 * lists drop first, so the panel shows the change. An idle run ends, and its
 * next message starts a CLI that reads everything afresh, since a running CLI
 * does not pick up servers added to its config. A run under Remote Control
 * holds the phone's connection, so it reloads in place instead: plugins with
 * their servers, skills, and a reconnect for each server that had failed.
 * Returns how the run was reloaded.
 */
export async function reloadTools(cwd: string, run?: LiveRun): Promise<'fresh' | 'in-place'> {
  forgetCommands(cwd)
  closeAllProbes()
  if (!run) return 'fresh'
  if (run.busy) throw new BusyError(BUSY)
  if (!run.remote) {
    run.stop()
    return 'fresh'
  }
  // A turn sent from the phone may have started since; the CLI refuses then.
  const reloaded = await run.q.reloadPlugins({ refuseIfBusy: true }).catch((err) => {
    if ((err as { errorCode?: string }).errorCode === 'reload_plugins_busy') throw new BusyError(BUSY)
    throw err
  })
  await run.q.reloadSkills()
  await Promise.allSettled(reloaded.mcpServers.filter((s) => s.status === 'failed').map((s) => run.q.reconnectMcpServer(s.name)))
  return 'in-place'
}
