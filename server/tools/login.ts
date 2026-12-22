import { claudeBin } from '../claude/cli'

/**
 * Signing in to MCP servers that need it, through `claude mcp login`: the CLI
 * opens the browser on this Mac and waits for the redirect, which can take a
 * while, so the sign-in runs in the background and the page polls for it.
 */

/** How long a sign-in may wait for the browser before it is given up. */
const LOGIN_TIMEOUT = 5 * 60_000
/** A login that fails at once (unknown server, wrong transport) does so well within this. */
const EARLY_FAILURE = 3_000

const logins = new Set<string>()

/** Servers with a sign-in waiting on the browser. */
export const signingIn = () => [...logins]

/**
 * Starts a sign-in for `name` and returns once the browser is on its way.
 * A login that fails at once throws the CLI's reason; one that succeeds later
 * calls `onDone`, so the caller can reconnect the server and drop stale lists.
 */
export async function startLogin(name: string, cwd: string, onDone: () => void, bin = claudeBin()) {
  if (logins.has(name)) return
  const p = Bun.spawn([bin, 'mcp', 'login', name], { cwd, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' })
  logins.add(name)
  const timer = setTimeout(() => p.kill(), LOGIN_TIMEOUT)
  const ended = p.exited.then((code) => {
    clearTimeout(timer)
    logins.delete(name)
    if (code === 0) onDone()
    return code
  })
  const code = await Promise.race([ended, Bun.sleep(EARLY_FAILURE).then(() => undefined)])
  if (code === undefined || code === 0) return
  // The CLI prints its reason on either stream; the first line is the sentence.
  const said = `${await new Response(p.stderr).text()}\n${await new Response(p.stdout).text()}`.trim()
  throw new Error(said.split('\n')[0] || `Signing in to ${name} failed.`)
}
