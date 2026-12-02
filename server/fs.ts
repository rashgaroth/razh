import { existsSync } from 'node:fs'
import { readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { listSessions, query, type ModelInfo, type SlashCommand } from '@anthropic-ai/claude-agent-sdk'
import { APP_DIR } from './guard'

/**
 * Folder picker and `@path` backend. Lists directory and file names only; file
 * contents are never read. Paths accept a leading `~`.
 */

const HOME = homedir()
const PINNED_FILE = join(APP_DIR, 'pinned.json')
const SKIP = new Set(['node_modules', '.git', 'Library', '.Trash'])

export function expand(p: string) {
  const raw = p.trim() || '~'
  const abs = raw === '~' ? HOME : raw.startsWith('~/') ? join(HOME, raw.slice(2)) : raw
  return resolve(abs)
}

export type DirEntry = { name: string; path: string; git: boolean }

async function subdirs(dir: string, showHidden: boolean): Promise<DirEntry[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  return entries
    .filter((e) => e.isDirectory() && !SKIP.has(e.name) && (showHidden || !e.name.startsWith('.')))
    .map((e) => {
      const path = join(dir, e.name)
      return { name: e.name, path, git: existsSync(join(path, '.git')) }
    })
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
}

export async function listDir(input: string) {
  const path = expand(input)
  if (!(await stat(path)).isDirectory()) throw new Error('Not a directory.')
  return {
    path,
    parent: path === '/' ? null : dirname(path),
    git: existsSync(join(path, '.git')),
    entries: await subdirs(path, false),
  }
}

/** Suggestions for a partially typed path such as `~/Doc` or `~/Documents/nv`. */
export async function complete(input: string) {
  const raw = input.trim() || '~/'
  const endsWithSlash = raw.endsWith('/')
  const dir = endsWithSlash ? expand(raw) : dirname(expand(raw))
  const prefix = endsWithSlash ? '' : basename(expand(raw)).toLowerCase()
  try {
    const all = await subdirs(dir, prefix.startsWith('.'))
    const starts = all.filter((e) => e.name.toLowerCase().startsWith(prefix))
    const contains = prefix ? all.filter((e) => !starts.includes(e) && e.name.toLowerCase().includes(prefix)) : []
    return { dir, entries: [...starts, ...contains].slice(0, 30) }
  } catch {
    return { dir, entries: [] }
  }
}

/**
 * The macOS folder dialog, brought in front of the browser and opened at `start`
 * (home if missing). Undefined when the user cancels; throws on any other failure.
 * The start path travels as an argument, never inside the script.
 */
export async function chooseFolder(start?: string) {
  const at = start && existsSync(expand(start)) ? expand(start) : HOME
  const proc = Bun.spawn(
    [
      'osascript',
      '-e', 'on run argv',
      '-e', 'activate',
      '-e', 'return POSIX path of (choose folder with prompt "Folder for the new session" default location (POSIX file (item 1 of argv)))',
      '-e', 'end run',
      at,
    ],
    { stdout: 'pipe', stderr: 'pipe' },
  )
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited])
  if (code === 0) return out.trim().replace(/(.)\/$/, '$1')
  if (err.includes('-128')) return undefined
  throw new Error(err.trim().split('\n').pop() || 'The folder dialog did not open.')
}

async function readPinned(): Promise<string[]> {
  try {
    const list = JSON.parse(await readFile(PINNED_FILE, 'utf8'))
    return Array.isArray(list) ? list.filter((p): p is string => typeof p === 'string') : []
  } catch {
    return []
  }
}

export async function setPinned(path: string, pinned: boolean) {
  const abs = expand(path)
  const list = (await readPinned()).filter((p) => p !== abs)
  await writeFile(PINNED_FILE, JSON.stringify(pinned ? [abs, ...list] : list, null, 2))
}

const DAY = 86_400_000

/** Folders worth one click: pinned first, then past session folders ranked by use and recency. */
export async function places() {
  const [pinned, sessions] = await Promise.all([readPinned(), listSessions()])
  const score = new Map<string, { score: number; last: number; count: number }>()
  const now = Date.now()
  for (const s of sessions) {
    if (!s.cwd) continue
    const cur = score.get(s.cwd) ?? { score: 0, last: 0, count: 0 }
    // Each session counts, decaying with age (half-life of about two weeks).
    cur.score += Math.pow(0.5, (now - s.lastModified) / (14 * DAY))
    cur.last = Math.max(cur.last, s.lastModified)
    cur.count++
    score.set(s.cwd, cur)
  }
  const recent = [...score.entries()]
    .filter(
      ([p]) =>
        p !== '/' && p !== HOME && !pinned.includes(p) && existsSync(p) && !p.startsWith('/private/') && !p.startsWith('/var/folders/'),
    )
    .sort((a, b) => b[1].score - a[1].score)
    .slice(0, 12)
    .map(([path, s]) => ({ path, name: basename(path) || path, last: s.last, count: s.count }))
  return {
    home: HOME,
    pinned: pinned.filter((p) => existsSync(p)).map((path) => ({ path, name: basename(path) || path, last: score.get(path)?.last, count: score.get(path)?.count ?? 0 })),
    recent,
  }
}

// An input stream that never yields: the CLI starts, answers control requests, and sends nothing.
const idle = (): AsyncIterable<never> => ({ [Symbol.asyncIterator]: () => ({ next: () => new Promise(() => {}) }) })

let models: Promise<ModelInfo[]> | null = null

/** Models the installed CLI offers, asked once per server start. */
export function supportedModels() {
  models ??= (async () => {
    const q = query({ prompt: idle(), options: { cwd: HOME } })
    try {
      return await q.supportedModels()
    } finally {
      q.close()
    }
  })().catch((err) => {
    models = null
    throw err
  })
  return models
}

// ponytail: commands are cached per folder for 10 minutes; a skill added meanwhile shows after
// that, or at once in a session that is running (its live list is used instead).
const COMMANDS_TTL = 10 * 60_000
const commandCache = new Map<string, { at: number; list: Promise<SlashCommand[]> }>()

/** Commands and skills a session started in `cwd` would offer, without starting one. */
export function supportedCommands(cwd: string) {
  const hit = commandCache.get(cwd)
  if (hit && Date.now() - hit.at < COMMANDS_TTL) return hit.list
  const list = (async () => {
    const q = query({ prompt: idle(), options: { cwd } })
    try {
      return await q.supportedCommands()
    } finally {
      q.close()
    }
  })()
  commandCache.set(cwd, { at: Date.now(), list })
  list.catch(() => commandCache.delete(cwd))
  return list
}

const FILE_LIMIT = 30
const SCAN_LIMIT = 20_000
const SCAN_MS = 1_500
/** Folders that hold generated or vendored files, never worth mentioning. */
const PRUNE = new Set([...SKIP, 'dist', 'build', 'out', 'coverage', 'target', 'vendor', 'Pods', 'venv', '__pycache__'])

/** Every file in `cwd` the way git sees it (tracked plus untracked, minus ignored). */
async function gitFiles(cwd: string) {
  const proc = Bun.spawn(['git', 'ls-files', '--cached', '--others', '--exclude-standard'], { cwd, stdout: 'pipe', stderr: 'ignore' })
  const out = await new Response(proc.stdout).text()
  return (await proc.exited) === 0 ? out.split('\n').filter(Boolean).slice(0, SCAN_LIMIT) : undefined
}

/**
 * Outside git (e.g. a folder holding several repos): a breadth-first walk that
 * never enters hidden or generated folders, so shallow files come first and a
 * tree full of node_modules still answers within SCAN_MS.
 */
async function walkFiles(cwd: string) {
  const files: string[] = []
  const queue = ['']
  const until = Date.now() + SCAN_MS
  while (queue.length && files.length < SCAN_LIMIT && Date.now() < until) {
    const dir = queue.shift()!
    let entries
    try {
      entries = await readdir(join(cwd, dir), { withFileTypes: true })
    } catch {
      continue
    }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue
      const path = dir ? `${dir}/${e.name}` : e.name
      if (e.isDirectory()) {
        if (!PRUNE.has(e.name)) queue.push(path)
      } else if (e.isFile()) files.push(path)
    }
  }
  return files
}

// ponytail: a folder's file list is reused for 30 s so each keystroke only filters;
// a file created meanwhile shows up after that.
const FILES_TTL = 30_000
const fileCache = new Map<string, { at: number; list: Promise<string[]> }>()

function projectFiles(cwd: string) {
  const hit = fileCache.get(cwd)
  if (hit && Date.now() - hit.at < FILES_TTL) return hit.list
  const list = gitFiles(cwd).then((git) => git ?? walkFiles(cwd))
  fileCache.set(cwd, { at: Date.now(), list })
  list.catch(() => fileCache.delete(cwd))
  return list
}

/** Files in `cwd` matching `q`, for `@path` mentions: name prefix first, then path substring. */
export async function findFiles(cwd: string, q: string) {
  const files = await projectFiles(cwd)
  const needle = q.trim().toLowerCase()
  if (!needle) return files.slice(0, FILE_LIMIT)
  const starts: string[] = []
  const contains: string[] = []
  for (const f of files) {
    const lower = f.toLowerCase()
    if (basename(lower).startsWith(needle)) starts.push(f)
    else if (lower.includes(needle)) contains.push(f)
    if (starts.length >= FILE_LIMIT) break
  }
  return [...starts, ...contains].slice(0, FILE_LIMIT)
}
