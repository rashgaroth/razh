import { branchName, git, openRepo } from './repo'

/**
 * GitHub Actions for the Git tab, through the `gh` CLI and the user's own
 * login: RAZH stores no token. Every call names the repo (`-R owner/name`), so
 * a clone with several remotes never meets gh's interactive picker.
 */

const READ_MS = 15_000
const WRITE_MS = 30_000
const MAX_LOG = 512 * 1024
const TAIL = 300
const ID = /^\d{1,20}$/

const RUN_FIELDS = 'databaseId,number,attempt,name,workflowName,displayTitle,status,conclusion,event,headBranch,headSha,createdAt,startedAt,updatedAt,url'

export async function gh(args: string[], cwd: string, timeout = READ_MS) {
  const bin = Bun.which('gh')
  if (!bin) throw new Error('GitHub CLI (gh) is not installed.')
  const env = { ...process.env, GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', NO_COLOR: '1', CLICOLOR: '0' }
  const p = Bun.spawn([bin, ...args], { cwd, env, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe', timeout })
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited])
  if (p.signalCode) throw new Error('GitHub took too long to answer.')
  if (code !== 0) throw new Error(err.trim().split('\n').slice(-3).join('\n') || `gh exited with ${code}`)
  return out
}

/** `owner/name` from a GitHub remote URL (ssh, scp-style or https), else null. */
export function parseGithubRemote(url: string) {
  const m = /^(?:https?:\/\/(?:[^@/]+@)?|ssh:\/\/(?:[^@/]+@)?|[^@/\s]+@)github\.com[:/]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(url.trim())
  return m ? `${m[1]}/${m[2]}` : null
}

export async function ghRepo(repo: string) {
  await openRepo(repo)
  const url = await git(['remote', 'get-url', 'origin'], repo).catch(() => '')
  const name = parseGithubRemote(url)
  if (!name) throw new Error('Not a GitHub repository.')
  return name
}

export async function runs(repo: string, branch?: string | null) {
  const name = await ghRepo(repo)
  const only = branch ? ['-b', await branchName(repo, branch)] : []
  return JSON.parse(await gh(['run', 'list', '-R', name, '-L', '30', ...only, '--json', RUN_FIELDS], repo)) as unknown[]
}

function runId(id: unknown) {
  if (typeof id !== 'string' || !ID.test(id)) throw new Error('Invalid run.')
  return id
}

export async function run(repo: string, id: unknown) {
  const name = await ghRepo(repo)
  return JSON.parse(await gh(['run', 'view', runId(id), '-R', name, '--json', 'databaseId,status,conclusion,attempt,url,jobs'], repo))
}

export type LogStep = { job: string; step: string; lines: string[]; cut: number }

// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;]*[A-Za-z]/g

/**
 * `gh run view --log-failed`: `job\tstep\t<timestamp> text` per line. Grouped
 * by job and step, timestamps and colors dropped, the last lines of each step
 * kept (`cut` counts the rest).
 */
export function parseFailedLog(text: string, tail = TAIL): LogStep[] {
  const steps = new Map<string, LogStep>()
  for (const raw of text.split('\n')) {
    const [job, step, rest] = raw.split('\t')
    if (rest === undefined) continue
    const line = rest
      .replace(/^﻿/, '')
      .replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z ?/, '')
      .replace(ANSI, '')
      .replace(/^##\[(group|endgroup)\]/, '')
      .replace(/^##\[(error|warning)\]/, (_, k: string) => `${k}: `)
    const key = `${job}\t${step}`
    let s = steps.get(key)
    if (!s) steps.set(key, (s = { job, step, lines: [], cut: 0 }))
    s.lines.push(line)
    if (s.lines.length > tail) {
      s.lines.shift()
      s.cut++
    }
  }
  return [...steps.values()]
}

export async function failedLog(repo: string, id: unknown) {
  const name = await ghRepo(repo)
  const out = await gh(['run', 'view', runId(id), '-R', name, '--log-failed'], repo, WRITE_MS)
  // Only the end matters when it fails; a huge log keeps its last half megabyte.
  const truncated = out.length > MAX_LOG
  return { steps: parseFailedLog(truncated ? out.slice(out.indexOf('\n', out.length - MAX_LOG) + 1) : out), truncated }
}

export const RUN_ACTIONS = ['rerun', 'rerun-failed', 'cancel'] as const

export async function runAction(repo: string, id: unknown, action: unknown) {
  if (!RUN_ACTIONS.includes(action as (typeof RUN_ACTIONS)[number])) throw new Error('Unknown action.')
  const run = runId(id)
  const name = await ghRepo(repo)
  const args = action === 'cancel' ? ['run', 'cancel', run] : ['run', 'rerun', run, ...(action === 'rerun-failed' ? ['--failed'] : [])]
  await gh([...args, '-R', name], repo, WRITE_MS)
}
