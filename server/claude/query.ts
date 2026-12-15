import { spawn } from 'node:child_process'
import { query as sdkQuery, type SpawnedProcess, type SpawnOptions } from '@anthropic-ai/claude-agent-sdk'

/**
 * The Agent SDK's `query()` with the Claude Code CLI started in a process group
 * of its own. MCP servers the CLI starts join that group; once the CLI exits,
 * whatever is left in the group is ended. Without this, a server that ignores
 * its parent's SIGTERM or a closed stdin outlives every session and keeps its
 * file descriptors open (one stdio server leaked about 200 per session).
 */

/** Time a leftover process gets to exit on SIGTERM before it is killed. */
const REAP_GRACE_MS = 2_000

/** Process groups of CLIs still running, so a shutdown can end them with their MCP servers. */
const groups = new Set<number>()

/** Sends `signal` to every process in group `pgid`; false once the group is empty. */
function signalGroup(pgid: number, signal: NodeJS.Signals | 0) {
  try {
    process.kill(-pgid, signal)
    return true
  } catch {
    return false
  }
}

/** Ends the processes a CLI left in its group: SIGTERM, then SIGKILL for any that ignore it. */
export function reapGroup(pgid: number, graceMs = REAP_GRACE_MS) {
  if (!signalGroup(pgid, 'SIGTERM')) return
  // ponytail: a pgid freed and reused within the grace window would be hit; leaders of new groups take fresh pids, so this is near impossible.
  setTimeout(() => signalGroup(pgid, 'SIGKILL'), graceMs).unref()
}

/** Starts the CLI as the leader of a new process group and reaps the group when it exits. */
export function spawnInGroup({ command, args, cwd, env, signal }: SpawnOptions): SpawnedProcess {
  // stderr goes to RAZH's own log: an unread pipe would fill and stall the CLI.
  const child = spawn(command, args, { cwd, env, signal, detached: true, stdio: ['pipe', 'pipe', 'inherit'] })
  const pgid = child.pid
  if (!pgid) return child
  groups.add(pgid)
  child.once('exit', () => {
    groups.delete(pgid)
    reapGroup(pgid)
  })
  return child
}

/**
 * Ends every running CLI and its MCP servers, for server shutdown. Without it a
 * CLI that loses its parent exits on the closed stdin and leaves its servers behind.
 */
export async function reapAll(graceMs = REAP_GRACE_MS) {
  const live = [...groups]
  if (!live.filter((g) => signalGroup(g, 'SIGTERM')).length) return
  await Bun.sleep(graceMs)
  for (const g of live) signalGroup(g, 'SIGKILL')
}

/** `query()` from the Agent SDK, launching the CLI through `spawnInGroup`. */
export const query: typeof sdkQuery = (params) =>
  sdkQuery({
    ...params,
    // A custom spawner makes the SDK warn about MCP servers on the command line; 'argv' keeps today's behavior.
    options: { mcpServersDelivery: 'argv', ...params.options, spawnClaudeCodeProcess: spawnInGroup },
  })
