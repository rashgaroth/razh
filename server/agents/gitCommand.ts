import { absolute, argValue, ask, checkPath, namesPath, type Reach, type Verdict } from './reach'

/**
 * The judgement on git and gh commands. Reading, branching, committing,
 * pushing `agent/` branches to a configured remote and opening pull requests
 * on the repository's own GitHub go ahead; anything that runs a command of
 * its choosing, writes a file it names, sets config or reaches another
 * repository asks.
 */

const allow: Verdict = { behavior: 'allow' }

/** git subcommands that only read. */
const GIT_READS = new Set(
  'status log diff show rev-parse ls-files ls-tree blame describe shortlog grep merge-base cat-file for-each-ref reflog show-ref rev-list version'.split(' '),
)

/** git subcommands that change the repository or its working tree. Config, remotes and submodules are not among them: each can make git run a command. */
const GIT_CHANGES = new Set(
  'add commit checkout switch restore reset stash worktree branch tag fetch pull rm mv clean apply cherry-pick revert rebase init gc prune am notes'.split(' '),
)

/** Settings `git -c` may set for one command. */
const GIT_SETTINGS = /^(?:user\.name|user\.email|commit\.gpgsign|color\.ui|advice\.\w+)=/

/** Options that run a command, write a file of their choosing or read a template, for any subcommand. */
const GIT_RISKY = /^--(?:output|ext-diff|textconv|template|upload-pack|receive-pack|exec|repo|open-files-in-pager)\b/

/** Options that run a command for one subcommand. */
const GIT_RISKY_FOR: Record<string, RegExp> = { rebase: /^-\w*x/, grep: /^-O/, clone: /^-u$/ }

/** gh commands that run on their own; checking a pull request out changes the working tree. */
const GH_READS = /^(?:pr (?:create|view|list|diff|checks|status|comment)|issue (?:view|list)|repo view|run (?:list|view)|api)$/

/** Flags whose value is a message, never a path the command touches. */
const MESSAGE_FLAGS = new Set(['-m', '--message', '-t', '--title', '-b', '--body', '--notes'])

/** The first path named in `args` that may not be read (or with `change`, changed). */
function named(args: string[], reach: Reach, cwd: string | undefined, change: boolean) {
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!
    if (MESSAGE_FLAGS.has(a)) {
      i++
      continue
    }
    const flag = a.startsWith('-')
    const value = argValue(a)
    if (!namesPath(value)) continue
    const verdict = checkPath(value, reach, cwd, change && !flag)
    if (verdict) return verdict
  }
  return undefined
}

/** A `git push` goes ahead on its own only to a configured remote, and only when every ref it names is an `agent/` branch. */
function pushNeedsDwi(args: string[]) {
  // Only flags that change nothing about what is pushed; quoting one (`'--force'`) does not hide it from this.
  if (args.some((a) => a.startsWith('-') && !['-u', '--set-upstream', '-q', '--quiet', '-v', '--verbose', '--no-verify', '--porcelain'].includes(a))) return true
  const [remote, ...refs] = args.filter((a) => !a.startsWith('-'))
  // `git push` with no refspec pushes whatever is checked out, which may be main; an address is not a remote Dwi set up.
  return !remote || !/^[\w.-]+$/.test(remote) || !refs.length || refs.some((r) => !/^(?:HEAD:)?(?:refs\/heads\/)?agent\/[\w./-]+$/.test(r))
}

/** The verdict on `git <args>` run in `cwd`. */
export function judgeGit(args: string[], reach: Reach, cwd: string | undefined): Verdict {
  let dir: string | undefined
  let i = 0
  for (; i < args.length && args[i]!.startsWith('-'); i++) {
    const a = args[i]!
    if (a === '-C') dir = args[++i]
    else if (a === '-c' && GIT_SETTINGS.test(args[i + 1] ?? '')) i++
    else if (a === '--no-pager' || a === '--no-optional-locks' || a === '-P') continue
    else return ask(`git ${a} needs your approval.`)
  }
  const [sub, ...rest] = args.slice(i)
  if (!sub) return allow
  if (dir !== undefined) {
    const verdict = checkPath(dir, reach, cwd, false)
    if (verdict) return verdict
  }
  const where = dir === undefined ? cwd : absolute(dir, cwd)
  if (rest.some((a) => GIT_RISKY.test(a) || GIT_RISKY_FOR[sub]?.test(a))) return ask(`git ${sub} with these options needs your approval.`)
  if (sub === 'push') return pushNeedsDwi(rest) ? ask('Pushing anything but an agent/ branch to a configured remote needs your approval.') : allow
  const flags = rest.filter((a) => a.startsWith('-'))
  const plain = rest.filter((a) => !a.startsWith('-'))
  const reads =
    GIT_READS.has(sub) ||
    (sub === 'branch' && !plain.length && !flags.some((f) => /^-(?:\w*[dDmMcCfu]|-(?:delete|move|copy|force|set-upstream|unset-upstream|edit))/.test(f))) ||
    (sub === 'tag' && (!rest.length || flags.some((f) => f === '-l' || f === '--list'))) ||
    (sub === 'remote' && (!plain.length || plain[0] === 'show' || plain[0] === 'get-url')) ||
    (sub === 'config' && flags.some((f) => /^--(?:get|list|get-all)$|^-l$/.test(f))) ||
    ((sub === 'stash' || sub === 'worktree') && plain[0] === 'list') ||
    (sub === 'fetch' && !flags.some((f) => f === '--prune' || f === '-p'))
  if (reads) return named(rest, reach, where, false) ?? allow
  if (!GIT_CHANGES.has(sub)) return ask(`git ${sub} needs your approval.`)
  // Adding or removing a worktree changes only the folder it names (and git's notes on it), wherever the repository is.
  if (sub === 'worktree' && (plain[0] === 'add' || plain[0] === 'remove') && plain.slice(1).some((a) => /^[/~]/.test(a)))
    return named(rest, reach, where, true) ?? allow
  // The repository it changes, and for a new worktree its folder.
  return checkPath(where ?? '.', reach, where, true) ?? named(rest, reach, where, sub === 'worktree') ?? allow
}

/** The verdict on `gh <args>` run in `cwd`. */
export function judgeGh(args: string[], reach: Reach, cwd: string | undefined): Verdict {
  // Another repository is somewhere a pull request or comment could carry the workspace's files to.
  if (args.some((a) => /^(?:-R|--repo)(?:=|$)/.test(a) || /^https?:|github\.com|#\d/.test(a))) return ask('gh on another repository needs your approval.')
  const sub = args
    .filter((a) => !a.startsWith('-'))
    .slice(0, 2)
    .join(' ')
  if (sub === 'pr checkout' || sub === 'repo clone' || sub === 'repo sync') return checkPath('.', reach, cwd, true) ?? named(args, reach, cwd, false) ?? allow
  if (!GH_READS.test(sub) && !GH_READS.test(args[0] ?? '')) return ask(`gh ${sub} needs your approval.`)
  if (args[0] === 'api') {
    // Reading is a GET with no fields; any field, input file or other method changes GitHub.
    const method = args.findIndex((a) => /^(?:-X|--method)(?:=|$)/.test(a))
    const verb = method < 0 ? 'GET' : args[method]!.includes('=') ? argValue(args[method]!) : args[method + 1]
    if (!/^GET$/i.test(verb ?? '') || args.some((a) => /^(?:-[fF]|--(?:field|raw-field|input))/.test(a))) return ask('Changing GitHub through its API needs your approval.')
  }
  return named(args, reach, cwd, false) ?? allow
}
