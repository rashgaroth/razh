import { homedir, tmpdir } from 'node:os'
import { isAbsolute, resolve, sep } from 'node:path'

/**
 * Where an agent may reach, and the checks on a path or an address that the
 * file tools and the shell judgement share.
 */

export type Verdict = { behavior: 'allow' } | { behavior: 'deny'; message: string } | { behavior: 'ask'; reason: string }

/** Where an agent may read and write, and the folder its run starts in (relative tool paths resolve against it). */
export type Reach = { tools: readonly string[]; writable: string[]; readable: string[]; cwd: string }

/** Places any command may read and write besides the agent's folders. */
export const SCRATCH = [tmpdir(), '/tmp', '/private/tmp', '/dev/null', '/dev/stdout', '/dev/stderr']

/**
 * Claude settings, the guides every agent starts from and git's own files
 * (hooks, config): changing them changes what the next run or commit does.
 */
export const PROTECTED = /(?:^|\/)\.(?:claude|git)(?:\/|$)|(?:^|\/)CLAUDE\.md$/

/** The approval card's reason for touching a PROTECTED path. */
export const PROTECTED_REASON = "Changing Claude settings, a CLAUDE.md or git's own files needs your approval."

/** A verdict that brings the call to Dwi. */
export const ask = (reason: string): Verdict => ({ behavior: 'ask', reason })

/** Whether `path` is `root` or inside it. */
export function within(path: string, root: string) {
  const p = resolve(path)
  const r = resolve(root)
  return p === r || p.startsWith(r.endsWith(sep) ? r : r + sep)
}

/** `~` and `$HOME` spelled out. */
export const expandHome = (path: string) => path.replace(/^(?:~|\$HOME|\$\{HOME\})(?=\/|$)/, homedir())

/** `path` made absolute against `cwd`; undefined when it is relative and the folder is not known. */
export function absolute(path: string, cwd: string | undefined) {
  const p = expandHome(path)
  if (isAbsolute(p)) return resolve(p)
  return cwd === undefined ? undefined : resolve(cwd, p)
}

/** Whether `path` lies in one of `roots`. */
const inside = (path: string, roots: string[]) => roots.some((r) => within(path, r))

/** Whether `path` is in a scratch place and not in any workspace folder, whose own rules come first. */
export const scratch = (path: string, reach: Reach) => !inside(path, reach.readable) && SCRATCH.some((r) => within(path, r))

/**
 * Whether an address could carry data out: a query string, or a host label or
 * path part long enough to hold a key or a file.
 *
 * ponytail: a length heuristic; short secrets fit in a short path. A host
 * allowlist is the upgrade once agents' sites are known.
 */
export function carriesData(url: string) {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return false
  }
  if (u.search.length > 1) return true
  return [...u.hostname.split('.'), ...u.pathname.split('/')].some((part) => part.length > 32)
}

/**
 * Checks that a path a command names may be read, or with `change`, changed,
 * where `cwd` is the folder the command runs in when the line says so.
 * Returns a verdict when it may not.
 */
export function checkPath(path: string, reach: Reach, cwd: string | undefined, change: boolean): Verdict | undefined {
  // ~user is another account's home, which expandHome does not spell out.
  if (/^~[^/]/.test(path)) return ask(`This command reaches another account's home (${path}).`)
  const abs = absolute(path, cwd)
  if (abs === undefined) {
    if (!change && !path.split('/').includes('..')) return undefined
    return change
      ? ask("This command changes files without saying in which folder; start it with cd into one of the agent's folders.")
      : ask(`This command reaches a folder it does not name (${path}).`)
  }
  if (scratch(abs, reach)) return undefined
  if (!inside(abs, reach.readable)) return ask(`This command reaches outside the workspace folders (${path}).`)
  if (!change) return undefined
  if (!reach.writable.length) return ask('This agent may not change files, and this command does.')
  if (!inside(abs, reach.writable)) return ask(`This command changes files outside this agent's folders (${path}).`)
  if (PROTECTED.test(abs)) return ask(PROTECTED_REASON)
  return undefined
}

/** Whether a word is a path the command names outright: absolute, home-relative or climbing with `..`. */
export const namesPath = (value: string) => /^(?:\/|~|\.\.(?:\/|$))/.test(value) || value.includes('/..')

/** What an argument gives: itself, or for an option the text after its `=` (empty when it has none). */
export const argValue = (a: string) => (a.startsWith('-') ? (a.includes('=') ? a.slice(a.indexOf('=') + 1) : '') : a)
