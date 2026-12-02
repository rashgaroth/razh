import { existsSync, realpathSync } from 'node:fs'
import { mkdtemp, readdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, isAbsolute, join } from 'node:path'

/**
 * Git for the Context panel's Git tab, through the git CLI. Reads never take
 * optional locks, so polling does not fight an agent's own git commands.
 * Nothing ever prompts: no terminal, no editor.
 */

const READ_MS = 8_000
const WRITE_MS = 60_000
const MAX_DIFF = 1024 * 1024
const MAX_FILES = 2_000
const LOG_LIMIT = 400

class GitError extends Error {}

export async function git(
  args: string[],
  cwd: string,
  { timeout = READ_MS, ok = [0], write = false, extraEnv = {} as Record<string, string> } = {},
) {
  const env: Record<string, string | undefined> = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_EDITOR: 'true', LC_ALL: 'C', ...extraEnv }
  if (!write) env.GIT_OPTIONAL_LOCKS = '0'
  const p = Bun.spawn(['git', '--literal-pathspecs', ...args], { cwd, env, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe', timeout })
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited])
  if (p.signalCode) throw new GitError(`git ${args[0]} took too long and was stopped.`)
  if (!ok.includes(code)) throw new GitError(gitMessage(err) || `git ${args[0]} exited with ${code}`)
  return out
}

/** Git's own words, minus the `hint:` prefixes, kept short enough for one panel. */
function gitMessage(err: string) {
  const lines = err
    .split('\n')
    .map((l) => l.replace(/^(hint|fatal|error): ?/, '').trim())
    .filter(Boolean)
  return [...new Set(lines)].join('\n').slice(0, 800)
}

/** A repo path is accepted only when it is a work tree's own top folder. */
export async function openRepo(repo: string) {
  const out = isAbsolute(repo) ? await git(['rev-parse', '--show-toplevel', '--absolute-git-dir'], repo).catch(() => '') : ''
  const [top, gitDir] = out.trim().split('\n')
  let real = ''
  try {
    real = realpathSync(repo)
  } catch {}
  if (!top || top !== real) throw new GitError('No git repository at this path.')
  return { gitDir }
}

/** The repo holding `cwd`, or the repos one level below it when `cwd` is a folder of repos. */
export async function repos(cwd: string) {
  const top = (await git(['rev-parse', '--show-toplevel'], cwd).catch(() => '')).trim()
  if (top) return { inside: true, repos: [{ path: top, name: basename(top) }] }
  const entries = await readdir(cwd, { withFileTypes: true }).catch(() => [])
  const found = entries
    .filter((e) => e.isDirectory() && !e.name.startsWith('.') && existsSync(join(cwd, e.name, '.git')))
    .map((e) => ({ path: join(cwd, e.name), name: e.name }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
  return { inside: false, repos: found }
}

export type FileCode = 'M' | 'A' | 'D' | 'R' | 'U'
export type GitFile = { path: string; oldPath?: string; code: FileCode; staged: boolean; unstaged: boolean; untracked: boolean }

function fileCode(x: string, y: string): FileCode {
  const c = x !== '.' ? x : y
  return c === 'A' || c === 'D' || c === 'R' ? c : c === 'C' ? 'A' : 'M'
}

/** `git status --porcelain=v2 --branch -z`. */
export function parseStatus(out: string) {
  const s = { oid: '', branch: '', detached: false, initial: false, upstream: undefined as string | undefined, ahead: 0, behind: 0, files: [] as GitFile[] }
  const recs = out.split('\0')
  for (let i = 0; i < recs.length; i++) {
    const r = recs[i]
    if (!r) continue
    if (r.startsWith('# ')) {
      const [, key, ...rest] = r.split(' ')
      const val = rest.join(' ')
      if (key === 'branch.oid') {
        s.initial = val === '(initial)'
        s.oid = s.initial ? '' : val
      }
      else if (key === 'branch.head') {
        s.detached = val === '(detached)'
        s.branch = s.detached ? '' : val
      } else if (key === 'branch.upstream') s.upstream = val
      else if (key === 'branch.ab') {
        const m = /^\+(\d+) -(\d+)$/.exec(val)
        if (m) [s.ahead, s.behind] = [Number(m[1]), Number(m[2])]
      }
      continue
    }
    if (s.files.length >= MAX_FILES) continue
    const kind = r[0]
    if (kind === '?') {
      s.files.push({ path: r.slice(2), code: 'A', staged: false, unstaged: true, untracked: true })
      continue
    }
    // Fields before the path: ordinary 8, renamed 9 (its old path is the next record), unmerged 10.
    const skip = kind === '1' ? 8 : kind === '2' ? 9 : kind === 'u' ? 10 : 0
    if (!skip) continue
    const [x, y] = r.slice(2, 4)
    const path = r.split(' ').slice(skip).join(' ')
    const oldPath = kind === '2' ? recs[++i] : undefined
    s.files.push({
      path,
      ...(oldPath ? { oldPath } : {}),
      code: kind === 'u' ? 'U' : fileCode(x, y),
      staged: kind !== 'u' && x !== '.',
      unstaged: kind === 'u' || y !== '.',
      untracked: false,
    })
  }
  return s
}

export async function status(repo: string) {
  const { gitDir } = await openRepo(repo)
  const [out, remotes, lastFetched] = await Promise.all([
    git(['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all'], repo),
    git(['remote'], repo),
    stat(join(gitDir, 'FETCH_HEAD')).then(
      (s) => s.mtimeMs,
      () => undefined,
    ),
  ])
  const parsed = parseStatus(out)
  return { ...parsed, truncated: parsed.files.length >= MAX_FILES, remotes: remotes.split('\n').filter(Boolean), lastFetched }
}

export type Branch = { name: string; remote: boolean; upstream?: string; head: boolean; time: number }

export async function branches(repo: string): Promise<Branch[]> {
  await openRepo(repo)
  const out = await git(['for-each-ref', '--format=%(refname)%1f%(upstream:short)%1f%(committerdate:unix)%1f%(HEAD)', 'refs/heads', 'refs/remotes'], repo)
  return out
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [ref, upstream, time, head] = line.split('\x1f')
      const remote = ref.startsWith('refs/remotes/')
      return { name: ref.replace(/^refs\/(heads|remotes)\//, ''), remote, upstream: upstream || undefined, head: head === '*', time: Number(time) }
    })
    .filter((b) => !(b.remote && b.name.endsWith('/HEAD')))
    .sort((a, b) => b.time - a.time)
}

export type RefKind = 'local' | 'remote' | 'tag'
export type Commit = {
  sha: string
  parents: string[]
  author: string
  time: number
  subject: string
  refs: { name: string; kind: RefKind; head?: boolean }[]
  unpushed: boolean
}

/** `%D` with `--decorate=full`: `HEAD -> refs/heads/main, refs/remotes/origin/main, tag: refs/tags/v1`. */
export function parseRefs(d: string): Commit['refs'] {
  const refs: Commit['refs'] = []
  for (const part of d.split(', ').filter(Boolean)) {
    const head = part.startsWith('HEAD -> ')
    const ref = part.replace(/^HEAD -> /, '').replace(/^tag: /, '')
    if (ref === 'HEAD' || /^refs\/remotes\/[^/]+\/HEAD$/.test(ref)) continue
    if (ref.startsWith('refs/heads/')) refs.push({ name: ref.slice(11), kind: 'local', ...(head ? { head } : {}) })
    else if (ref.startsWith('refs/remotes/')) refs.push({ name: ref.slice(13), kind: 'remote' })
    else if (ref.startsWith('refs/tags/')) refs.push({ name: ref.slice(10), kind: 'tag' })
  }
  return refs
}

export async function log(repo: string) {
  await openRepo(repo)
  const head = (await git(['rev-parse', '-q', '--verify', 'HEAD'], repo, { ok: [0, 1] })).trim()
  if (!head) return { head: '', commits: [] as Commit[], truncated: false }
  // ponytail: the newest 400 commits; add paging when someone scrolls past them.
  const [out, local] = await Promise.all([
    git(
      ['log', '--branches', '--remotes', '--tags', 'HEAD', '--topo-order', '--decorate=full', `-n${LOG_LIMIT}`, '--format=%H%x1f%P%x1f%an%x1f%at%x1f%s%x1f%D%x1e'],
      repo,
    ),
    git(['rev-list', `-n${LOG_LIMIT}`, 'HEAD', '--not', '--remotes'], repo),
  ])
  const unpushed = new Set(local.split('\n').filter(Boolean))
  const commits = out
    .split('\x1e')
    .map((r) => r.replace(/^\n/, ''))
    .filter(Boolean)
    .map((r): Commit => {
      const [sha, parents, author, time, subject, refs] = r.split('\x1f')
      return { sha, parents: parents.split(' ').filter(Boolean), author, time: Number(time), subject, refs: parseRefs(refs ?? ''), unpushed: unpushed.has(sha) }
    })
  return { head, commits, truncated: commits.length >= LOG_LIMIT }
}

/** A path inside the repo, as git prints it. */
function relPath(p: unknown) {
  if (typeof p !== 'string' || !p || p.length > 4096 || p.includes('\0') || isAbsolute(p) || p.split('/').includes('..')) {
    throw new GitError('Invalid path.')
  }
  return p
}

const SHA = /^[0-9a-f]{7,40}$/

function capped(patch: string) {
  if (patch.length <= MAX_DIFF) return { patch, truncated: false }
  const cut = patch.lastIndexOf('\ndiff --git', MAX_DIFF)
  return { patch: patch.slice(0, cut > 0 ? cut + 1 : MAX_DIFF), truncated: true }
}

export type DiffQuery = { path?: string | null; old?: string | null; untracked?: boolean; commit?: string | null }

/** A working-tree file against HEAD (staged and not), or a whole commit against its first parent. */
export async function diff(repo: string, q: DiffQuery): Promise<{ patch: string; truncated: boolean; message?: string }> {
  await openRepo(repo)
  const flags = ['--no-color', '--no-ext-diff', '-M']
  if (q.commit) {
    if (!SHA.test(q.commit)) throw new GitError('Invalid commit.')
    const out = await git(['show', ...flags, '--diff-merges=first-parent', '--format=%B%x1e', q.commit, '--'], repo)
    const at = out.indexOf('\x1e')
    return { message: out.slice(0, at).trim(), ...capped(out.slice(at + 1).replace(/^\n+/, '')) }
  }
  const path = relPath(q.path)
  if (q.untracked) return capped(await git(['diff', ...flags, '--no-index', '--', '/dev/null', path], repo, { ok: [0, 1] }))
  const paths = q.old ? [relPath(q.old), path] : [path]
  const hasHead = (await git(['rev-parse', '-q', '--verify', 'HEAD'], repo, { ok: [0, 1] })).trim() !== ''
  return capped(await git(['diff', ...flags, ...(hasHead ? ['HEAD'] : ['--cached']), '--', ...paths], repo))
}

export async function branchName(repo: string, name: unknown) {
  if (typeof name !== 'string' || !name || name.startsWith('-') || name.length > 250) throw new GitError('Invalid branch name.')
  await git(['check-ref-format', '--branch', name], repo).catch(() => {
    throw new GitError(`“${name}” is not a valid branch name.`)
  })
  return name
}

function pathList(v: unknown) {
  if (!Array.isArray(v) || v.length === 0 || v.length > 5_000) throw new GitError('Invalid paths.')
  return v.map(relPath)
}

/**
 * What committing these paths would record, without touching the real index:
 * HEAD's tree in a throwaway index, plus the paths as they are on disk.
 */
export async function selectedDiff(repo: string, rawPaths: unknown, extra: string[] = []) {
  await openRepo(repo)
  const paths = pathList(rawPaths)
  const dir = await mkdtemp(join(tmpdir(), 'razh-index-'))
  const env = { extraEnv: { GIT_INDEX_FILE: join(dir, 'index') } }
  try {
    const hasHead = (await git(['rev-parse', '-q', '--verify', 'HEAD'], repo, { ok: [0, 1] })).trim() !== ''
    if (hasHead) await git(['read-tree', 'HEAD'], repo, { ...env, write: true })
    await git(['add', '-A', '--', ...paths], repo, { ...env, write: true })
    return await git(['diff', '--cached', '--no-color', '--no-ext-diff', '-M', ...extra], repo, env)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

const upstreamOf = (repo: string) =>
  git(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], repo).then(
    (o) => o.trim(),
    () => '',
  )

/** The remote a first push goes to: `origin`, else the only one there is. */
export async function remoteOf(repo: string) {
  const remotes = (await git(['remote'], repo)).split('\n').filter(Boolean)
  const remote = remotes.includes('origin') ? 'origin' : remotes[0]
  if (!remote) throw new GitError('This repository has no remote to push to.')
  return remote
}

/**
 * The paths `git add` can match: on disk or still in the index. The old path of
 * a staged rename is in neither, so `git add` would refuse the whole list;
 * `git commit --only` still records its removal from HEAD.
 */
async function addable(repo: string, paths: string[]) {
  const indexed = new Set((await git(['ls-files', '-z', '--cached', '--', ...paths], repo)).split('\0').filter(Boolean))
  return paths.filter((p) => indexed.has(p) || existsSync(join(repo, p)))
}

export const ACTIONS = ['fetch', 'pull', 'push', 'commit', 'switch', 'branch'] as const
export type GitAction = (typeof ACTIONS)[number]

/** Everything the Git tab can change. Validates its own input; git's refusal comes back as the error. */
export async function action(repo: string, body: Record<string, unknown>) {
  await openRepo(repo)
  const w = { write: true, timeout: WRITE_MS }
  switch (body.action as GitAction) {
    case 'fetch':
      return git(['fetch', '--all', '--prune'], repo, w)
    case 'pull': {
      // Merge like GitHub Desktop does, unless the user set their own pull.rebase.
      const set = (await git(['config', '--get', 'pull.rebase'], repo, { ok: [0, 1] })).trim()
      return git(['pull', ...(set ? [] : ['--no-rebase'])], repo, w)
    }
    case 'push': {
      if (await upstreamOf(repo)) return git(['push'], repo, w)
      return git(['push', '-u', await remoteOf(repo), 'HEAD'], repo, w)
    }
    case 'commit': {
      // GitHub Desktop's model: the checked files, as they are on disk, become the commit.
      // Whatever else sits in the index stays there, uncommitted.
      const summary = typeof body.summary === 'string' ? body.summary.trim() : ''
      const description = typeof body.description === 'string' ? body.description.trim() : ''
      if (!summary || summary.length > 500 || description.length > 20_000) throw new GitError('A commit needs a summary.')
      const paths = pathList(body.paths)
      const add = await addable(repo, paths)
      if (add.length) await git(['add', '-A', '--', ...add], repo, w)
      return git(['commit', '-m', summary, ...(description ? ['-m', description] : []), '--only', '--', ...paths], repo, w)
    }
    case 'switch': {
      // A remote branch (`origin/x`) is checked out as a local branch tracking it.
      if (body.remote === true) {
        const name = await branchName(repo, body.branch)
        const local = name.slice(name.indexOf('/') + 1)
        return git(['switch', '--track', '-c', await branchName(repo, local), `refs/remotes/${name}`], repo, w)
      }
      return git(['switch', await branchName(repo, body.branch)], repo, w)
    }
    case 'branch':
      return git(['switch', '-c', await branchName(repo, body.name)], repo, w)
    default:
      throw new GitError('Unknown action.')
  }
}
