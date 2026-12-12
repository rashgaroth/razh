import { homedir } from 'node:os'
import { resolve } from 'node:path'
import { carriesData, PROTECTED, PROTECTED_REASON, within, type Reach, type Verdict } from './reach'
import { judgeCommand } from './shell'

/**
 * What an agent may do without Dwi. Branches, commits, pushes of `agent/`
 * branches and pull requests go ahead; merging, pushing anything else,
 * releasing and deploying come to Dwi as an approval card. File tools are
 * held to the folders the agent was given; Bash commands are judged in
 * `shell.ts`.
 */

const FILE_WRITERS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])
const FILE_READERS = new Set(['Read', 'Grep', 'Glob', 'LS'])
/** Harmless bookkeeping tools every agent keeps. */
const ALWAYS = new Set(['TodoWrite'])

/** The verdict on one tool call. */
export function judge(tool: string, input: Record<string, unknown>, reach: Reach): Verdict {
  if (ALWAYS.has(tool)) return { behavior: 'allow' }
  if (!reach.tools.includes(tool) && !(tool === 'MultiEdit' && reach.tools.includes('Edit'))) {
    return { behavior: 'deny', message: `This agent is not allowed to use ${tool}.` }
  }
  // Relative tool paths resolve against the folder the run started in.
  const at = (path: string) => resolve(reach.cwd, path.replace(/^~(?=\/|$)/, homedir()))
  if (FILE_WRITERS.has(tool)) {
    const path = String(input.file_path ?? input.notebook_path ?? '')
    if (!path || !reach.writable.some((root) => within(at(path), root)))
      return { behavior: 'deny', message: `This agent may only change files in: ${reach.writable.join(', ') || 'no folder'}.` }
    if (PROTECTED.test(at(path))) return { behavior: 'ask', reason: PROTECTED_REASON }
    return { behavior: 'allow' }
  }
  if (FILE_READERS.has(tool)) {
    const path = typeof input.file_path === 'string' ? input.file_path : typeof input.path === 'string' ? input.path : ''
    // A Glob pattern names the folder it searches up to its first wildcard.
    const pattern = tool === 'Glob' && typeof input.pattern === 'string' ? (input.pattern.split(/[*?[{]/)[0] ?? '') : ''
    for (const p of [path, pattern].filter(Boolean)) {
      const full = tool === 'Glob' && p === pattern && path ? resolve(at(path), p) : at(p)
      if (!reach.readable.some((root) => within(full, root)))
        return { behavior: 'deny', message: `This agent may only read the workspace folders: ${reach.readable.join(', ')}.` }
    }
    return { behavior: 'allow' }
  }
  if (tool === 'WebFetch' && carriesData(String(input.url ?? '')))
    return { behavior: 'ask', reason: 'Fetching an address that could carry data out needs your approval.' }
  if (tool === 'Bash') return judgeCommand(String(input.command ?? ''), reach)
  return { behavior: 'allow' }
}
