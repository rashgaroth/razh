import { resolve, sep } from 'node:path'

/**
 * What an agent may do without Dwi. Branches, commits, pushes of `agent/`
 * branches and pull requests go ahead; merging, pushing anything else,
 * releasing and deploying come to Dwi as an approval card. File tools are
 * held to the folders the agent was given.
 *
 * ponytail: Bash is judged by its command text only, so a command can still
 * write outside the agent's folders (`cd /elsewhere && …`); Claude Code's
 * sandbox (`sandbox.filesystem`) is the upgrade once its network rules are
 * worked out for git and gh.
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
  [/\b(?:ssh|scp)\s/, 'Remote shells need your approval.'],
]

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
    return { behavior: 'allow' }
  }
  if (FILE_READERS.has(tool)) {
    const path = typeof input.file_path === 'string' ? input.file_path : typeof input.path === 'string' ? input.path : ''
    if (path && !reach.readable.some((root) => within(path, root)))
      return { behavior: 'deny', message: `This agent may only read the workspace folders: ${reach.readable.join(', ')}.` }
    return { behavior: 'allow' }
  }
  if (tool === 'Bash') {
    // Quoted text (commit messages, echo) is not a command; "Fix deploy script" must not need approval.
    const cmd = String(input.command ?? '').replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, "''")
    if (/\bsudo\b/.test(cmd)) return { behavior: 'deny', message: 'Agents do not run sudo.' }
    for (const [re, reason] of GATED) if (re.test(cmd)) return { behavior: 'ask', reason }
    if (pushNeedsDwi(cmd)) return { behavior: 'ask', reason: 'Pushing anything but an agent/ branch needs your approval.' }
    return { behavior: 'allow' }
  }
  return { behavior: 'allow' }
}
