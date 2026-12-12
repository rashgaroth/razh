import { homedir, tmpdir } from 'node:os'
import { resolve, sep } from 'node:path'

/**
 * What an agent may do without Dwi. Branches, commits, pushes of `agent/`
 * branches and pull requests go ahead; merging, pushing anything else,
 * releasing and deploying come to Dwi as an approval card. File tools are
 * held to the folders the agent was given.
 *
 * Bash is judged by its command text. Anything that hides the real command
 * from that judgement (`bash -c`, `eval`, a command held in a variable, an
 * interpreter running inline code) asks, and so does any path outside the
 * workspace folders, so `rm -rf ~/x` or `cat ~/.ssh/id_rsa` come to Dwi. A
 * command that changes files may name only the agent's own folders, and an
 * agent with no folders asks for any of them. Claude settings and CLAUDE.md
 * files always ask, since they decide what the next run may do.
 *
 * ponytail: a relative path is not resolved, so a write in the run's own
 * folder (the workspace folder, which holds the worktrees) goes through
 * unless it names `.claude` or CLAUDE.md.
 *
 * ponytail: text judgement, not isolation: a script already in a folder can
 * still do anything once run. Claude Code's sandbox (`sandbox.filesystem`)
 * is the upgrade once its network rules are worked out for git and gh.
 */

export type Verdict = { behavior: 'allow' } | { behavior: 'deny'; message: string } | { behavior: 'ask'; reason: string }

/** Where an agent may read and write. */
export type Reach = { tools: readonly string[]; writable: string[]; readable: string[] }

/** Commands that need Dwi, each with the reason the approval card shows. */
const GATED: [RegExp, string][] = [
  [/\bgit\b[^;&|\n]*\bmerge\b/, 'Merging needs your approval.'],
  [/\bgh\s+pr\s+merge\b/, 'Merging a pull request needs your approval.'],
  [/\bgit\b[^;&|\n]*\bpush\b[^;&|\n]*(?:--force\b|--force-with-lease\b|\s-f\b|\s\+)/, 'Force-pushing needs your approval.'],
  [/\bgit\b[^;&|\n]*\bpush\b[^;&|\n]*--(?:tags|mirror|all|delete)\b/, 'This push needs your approval.'],
  [/\bdeploy\b/i, 'Deploying needs your approval.'],
  [/\bvercel\b[^;&|\n]*--prod\b/, 'Deploying needs your approval.'],
  [/\b(?:npm|bun|pnpm|yarn)\s+publish\b/, 'Publishing a package needs your approval.'],
  [/\bgh\s+(?:release|workflow\s+run)\b/, 'Releases and workflow runs need your approval.'],
  [/\b(?:docker\s+push|kubectl|helm|terraform\s+apply|pulumi\s+up|pm2)\b/, 'Touching infrastructure needs your approval.'],
  [/\b(?:ssh|scp|rsync)\s/, 'Remote shells need your approval.'],
  [/\bgh\s+api\b[^;&|\n]*(?:(?:-X|--method)\s*(?:POST|PUT|PATCH|DELETE)\b|\s-[fF]\s|--(?:field|raw-field|input)\b)/i, 'Changing GitHub through its API needs your approval.'],
  [/\b(?:curl|wget|http|xh)\b[^;&|\n]*(?:(?:-X|--request|--method)\s*(?:POST|PUT|PATCH|DELETE)\b|\s-(?:d|F|T)\b|--(?:data[\w-]*|form|upload-file|post-data|post-file|json)\b)/i, 'Sending data out needs your approval.'],
]

/** Ways to run a command the text judgement cannot see. */
const HIDDEN: RegExp[] = [
  /\b(?:ba|z|da|k|fi)?sh\s+(?:-\w*c\b|<|$)/, // bash -c '…', sh < file
  /(?:^|[;&|(`]\s*)(?:eval|exec|source|xargs|\.)\s/, // eval "$x", . ./script, … | xargs git push
  /(?:^|[;&|(`]\s*)(?:env\s+)?(?:\w+=\S*\s+)*(?:\$|'')/, // $CMD push; a quoted command word ("git" merge)
  /\b(?:python3?|node|bun|deno|ruby|perl|php)\s+(?:-\w*[ce]\b|--eval\b|-\s*$|<)/, // inline code
]

/**
 * Command substitution, which the shell runs inside double quotes too: only
 * single quotes hide it. Each one is judged as a command of its own; one
 * nested in another is not unpicked and asks.
 */
const SUBSTITUTION = /\$\(([^()`]*)\)|`([^`]*)`/g

/** Commands that send data to another host, where a substitution's output would go out with them. */
const SENDS = /\b(?:curl|wget|http|xh|nc|ncat|socat)\b/

/** Commands that change files. Each needs the agent's own folders; an agent without folders asks. */
const WRITES =
  /(?:^|[;&|(]\s*)(?:rm|rmdir|mv|cp|mkdir|touch|chmod|chown|ln|truncate|dd|install|patch|tee|unlink|shred|wget|unzip|tar\s+-?\w*x\w*)\b|\b(?:rimraf|trash|del-cli)\b|\bcurl\b[^;&|\n]*\s(?:-\w*[oO]\b|--output\b|--remote-name)|\bfind\b[^;&|\n]*\s-(?:delete|exec|execdir|ok|okdir|fprint\w*)\b|\b(?:sed|g?awk)\s+(?:-\w+\s+)*-i|\bperl\s+-\w*i|>|\bgit\b[^;&|\n]*\b(?:checkout|switch|reset|commit|merge|rebase|stash|clean|restore|apply|am|cherry-pick|revert|worktree|pull|rm|mv|add|init|clone|gc|prune|filter-branch|filter-repo|update-ref|config|submodule|remote\s+(?:add|remove|rm|rename|set-url)|branch\s+(?:-\w*[dDfmMcC]|--(?:delete|force|move|copy))|tag\s+(?!-l\b|--list\b)(?=\w)|fetch\b[^;&|\n]*--prune|archive\b[^;&|\n]*\s(?:-o|--output))\b|\b(?:npm|bun|pnpm|yarn)\s+(?:install|i|add|remove|rm|uninstall|update|upgrade|link|ci)\b/

/** A `cd` that goes home or back, naming no folder the judgement can check. */
const BLIND_CD = /(?:^|[;&|(]\s*)(?:cd|pushd|popd)(?:\s+-)?\s*(?:$|[;&|)])/

/** A URL carrying a query string, the easy way to send data out in a plain GET. */
const URL_WITH_QUERY = /\bhttps?:\/\/[^\s'"]*\?[^\s'"]*=/

/** Redirections that write nothing: to /dev/null, or one stream into another. */
const HARMLESS_REDIRECT = /\d*>{1,2}\s*\/dev\/null|\d*>&\d/g

/** The agent settings and the guide every agent starts from: changing them changes what the next run may do. */
const AGENT_CONFIG = /(?:^|[\s/'"=:])\.claude(?:\/|\b)|CLAUDE\.md/

const FILE_WRITERS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])
const FILE_READERS = new Set(['Read', 'Grep', 'Glob', 'LS'])
/** Harmless bookkeeping tools every agent keeps. */
const ALWAYS = new Set(['TodoWrite'])

/** Whether `path` is `root` or inside it. */
export function within(path: string, root: string) {
  const p = resolve(path)
  const r = resolve(root)
  return p === r || p.startsWith(r.endsWith(sep) ? r : r + sep)
}

/** Paths a command may name besides the agent's folders. */
const SCRATCH = [tmpdir(), '/tmp', '/private/tmp', '/dev/null', '/dev/stdout', '/dev/stderr']

/** Quoted text a command only records (commit messages, pull request titles and bodies): a path in it is not touched. */
const MESSAGE_ARGS = /(?:\s-[mtb]|\s--(?:message|title|body|notes|subject))(?:=|\s+)(?:'[^']*'|"(?:\\.|[^"\\])*")/g

/** The first path in `cmd` outside `roots`: absolute, home-relative or climbing out with `..`. */
function strayPath(cmd: string, roots: string[]) {
  for (const m of cmd.matchAll(/(?:^|[\s=:'"(<>])((?:~|\$HOME|\$\{HOME\})(?:\/[^\s;&|'"<>)]*)?|\/(?!\/)[^\s;&|'"<>)]*|(?:\.\.\/)+[^\s;&|'"<>)]*|\.\.(?=$|[\s;&|]))/g)) {
    const raw = m[1]!
    const path = raw.replace(/^(?:~|\$HOME|\$\{HOME\})/, homedir())
    if (raw.startsWith('..')) return raw // relative climbs depend on the cwd; ask rather than guess
    if (![...roots, ...SCRATCH].some((r) => within(path, r))) return raw
  }
  return undefined
}

/** A `git push` is fine on its own only when every ref it names is an `agent/` branch. */
function pushNeedsDwi(cmd: string) {
  for (const m of cmd.matchAll(/\bgit\b[^;&|\n]*?\bpush\b([^;&|\n]*)/g)) {
    const args = m[1]!.trim().split(/\s+/).filter((a) => a && !a.startsWith('-'))
    // `git push` with no refspec pushes whatever is checked out, which may be main.
    const refs = args.slice(1)
    if (!refs.length || refs.some((r) => !/^(?:HEAD:)?(?:refs\/heads\/)?agent\/[\w./-]+$/.test(r))) return true
  }
  return false
}

/** The verdict on one tool call. */
export function judge(tool: string, input: Record<string, unknown>, reach: Reach): Verdict {
  if (ALWAYS.has(tool)) return { behavior: 'allow' }
  if (!reach.tools.includes(tool) && !(tool === 'MultiEdit' && reach.tools.includes('Edit'))) {
    return { behavior: 'deny', message: `This agent is not allowed to use ${tool}.` }
  }
  if (FILE_WRITERS.has(tool)) {
    const path = String(input.file_path ?? input.notebook_path ?? '')
    if (!path || !reach.writable.some((root) => within(path, root)))
      return { behavior: 'deny', message: `This agent may only change files in: ${reach.writable.join(', ') || 'no folder'}.` }
    if (AGENT_CONFIG.test(path)) return { behavior: 'ask', reason: 'Changing Claude settings or a CLAUDE.md needs your approval.' }
    return { behavior: 'allow' }
  }
  if (FILE_READERS.has(tool)) {
    const path = typeof input.file_path === 'string' ? input.file_path : typeof input.path === 'string' ? input.path : ''
    // Glob also takes an absolute pattern, which names the folder it searches.
    const pattern = tool === 'Glob' && typeof input.pattern === 'string' && /^[~/]/.test(input.pattern) ? input.pattern.replace(/^~/, homedir()).split(/[*?[{]/)[0]! : ''
    for (const p of [path, pattern]) if (p && !reach.readable.some((root) => within(p, root)))
      return { behavior: 'deny', message: `This agent may only read the workspace folders: ${reach.readable.join(', ')}.` }
    return { behavior: 'allow' }
  }
  if (tool === 'WebFetch' && URL_WITH_QUERY.test(String(input.url ?? '')))
    return { behavior: 'ask', reason: 'Fetching an address that carries data needs your approval.' }
  if (tool === 'Bash') {
    const raw = String(input.command ?? '')
    const unquoted = raw.replace(/'[^']*'/g, "''")
    const subs = [...unquoted.matchAll(SUBSTITUTION)]
    for (const s of subs) {
      const inner = judge('Bash', { command: s[1] ?? s[2] ?? '' }, reach)
      if (inner.behavior !== 'allow') return inner
    }
    if (/\$\(|`/.test(unquoted.replace(SUBSTITUTION, "''")))
      return { behavior: 'ask', reason: 'This command runs another command that cannot be checked first.' }
    // Quoted text (commit messages, echo) is not a command; "Fix deploy script" must not need approval.
    const cmd = raw.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, "''")
    if (subs.length && SENDS.test(cmd)) return { behavior: 'ask', reason: 'Sending command output to another host needs your approval.' }
    if (/\bsudo\b/.test(cmd)) return { behavior: 'deny', message: 'Agents do not run sudo.' }
    for (const [re, reason] of GATED) if (re.test(cmd)) return { behavior: 'ask', reason }
    if (pushNeedsDwi(cmd.replace(HARMLESS_REDIRECT, ''))) return { behavior: 'ask', reason: 'Pushing anything but an agent/ branch needs your approval.' }
    // A substitution's output in the command's place ("$(echo git) push") reads as a quoted word there.
    if (HIDDEN.some((re) => re.test(cmd.replace(SUBSTITUTION, "''"))))
      return { behavior: 'ask', reason: 'This command runs another command that cannot be checked first.' }
    // Paths are read from the raw text, so quoting one ("~/.ssh/id_rsa") does not hide it; only messages are left out.
    const paths = raw.replace(MESSAGE_ARGS, " ''")
    const stray = strayPath(paths, reach.readable)
    if (stray) return { behavior: 'ask', reason: `This command reaches outside the workspace folders (${stray}).` }
    if (BLIND_CD.test(cmd)) return { behavior: 'ask', reason: 'This command changes to a folder it does not name.' }
    if (SENDS.test(cmd) && URL_WITH_QUERY.test(raw)) return { behavior: 'ask', reason: 'Sending a request with data in its address needs your approval.' }
    if (WRITES.test(cmd.replace(HARMLESS_REDIRECT, ''))) {
      if (AGENT_CONFIG.test(paths)) return { behavior: 'ask', reason: 'Changing Claude settings or a CLAUDE.md needs your approval.' }
      if (!reach.writable.length) return { behavior: 'ask', reason: 'This agent may not change files, and this command does.' }
      const outside = strayPath(paths, reach.writable)
      if (outside) return { behavior: 'ask', reason: `This command changes files outside this agent's folders (${outside}).` }
      // The shell keeps its folder between commands, so a change must say where it happens: every path it names was
      // checked above, and a command naming none could be running anywhere.
      if (!/(?:^|[\s=:'"(<>])\/(?!\/)/.test(paths.replace(HARMLESS_REDIRECT, '')))
        return { behavior: 'ask', reason: "This command changes files without naming the folder; start it with cd into one of the agent's folders." }
    }
    return { behavior: 'allow' }
  }
  return { behavior: 'allow' }
}
