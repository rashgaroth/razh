import { lstat, open, readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'

/**
 * Context for the support panel that the SDK's message reader cannot give,
 * read straight from a Claude Code transcript:
 *
 * - Background shells (`Bash` with `run_in_background`). Their finish signal is
 *   a `<task-notification>` the CLI writes only as a raw `queue-operation`
 *   line, which the reader skips.
 * - Foreground commands still running. The CLI streams each one to
 *   `tasks/<id>.output` under its temp folder and deletes the file when the
 *   command returns, so the file is the only live view of its output.
 * - Published artifacts. The reader starts at the last compaction, so earlier
 *   artifacts would be lost.
 *
 * Transcripts grow to tens of MB, so each scan reads only the bytes appended
 * since the previous one.
 */
export type ShellStatus = 'running' | 'completed' | 'failed' | 'stopped'

export type Shell = {
  taskId: string
  toolUseId: string
  command: string
  description?: string
  startedAt?: number
  status: ShellStatus
  summary?: string
  outputTail?: string
}

/** A foreground command's output while it runs; the browser pairs it with the Bash call still waiting for a result. */
export type Foreground = { taskId: string; startedAt: number; outputTail: string }

type Tracked = Omit<Shell, 'outputTail' | 'taskId'> & { taskId?: string; outputPath?: string }

/** Only output files Claude Code itself writes are ever read. */
export const OUTPUT_PATH = /^\/(private\/)?tmp\/claude-\d+\/[^/]+\/[0-9a-f-]{36}\/tasks\/[A-Za-z0-9]+\.output$/
const TAIL_BYTES = 32 * 1024
const LAUNCHED = /Command running in background with ID: ([A-Za-z0-9]+)\. Output is being written to: (\S+?\.output)/

export type Artifact = { url: string; title: string }

type Scan = {
  path: string
  offset: number
  byTool: Map<string, Tracked>
  byTask: Map<string, Tracked>
  publishing: Map<string, { title?: string; file?: string; skip: string[]; url?: string }>
  artifacts: Map<string, Artifact>
  /** Tokens in the context as of the latest main-chain reply (or compaction), and the model. */
  usage?: ContextUsage
}

export type ContextUsage = { used: number; model?: string; compacted?: boolean }

const ARTIFACT_URL = /https:\/\/claude\.ai\/(?:code\/)?artifact\/[A-Za-z0-9_-]+/g
/** Calls that make or update an artifact; reads, lists, deletes and the quickstart do not. */
const PUBLISHES = new Set([undefined, 'publish'])

function textOf(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) return content.map((c) => (c && typeof c === 'object' && 'text' in c ? String(c.text) : '')).join('\n')
  return ''
}

const tag = (xml: string, name: string) => xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1]?.trim()

const RELEVANT = ['run_in_background', 'task-notification', 'Command running in background', 'TaskStop', 'KillShell', '"Artifact"', 'claude.ai/', '"usage"', 'compact_boundary']

/** Lines that record what happened; others (request blobs) repeat old history. */
const EVENT_LINES = new Set(['assistant', 'user', 'queue-operation', 'system'])

function apply(scan: Scan, entry: any) {
  if (!EVENT_LINES.has(entry?.type)) return
  if (entry.type === 'system') {
    // After a compaction the next reply has not counted the context yet; the CLI records the new size here.
    const post = entry.subtype === 'compact_boundary' ? entry.compactMetadata?.postTokens : undefined
    if (typeof post === 'number') scan.usage = { used: post, model: scan.usage?.model, compacted: true }
    return
  }
  const u = entry.type === 'assistant' && !entry.isSidechain ? entry.message?.usage : undefined
  if (u && entry.message.model !== '<synthetic>') {
    const n = (v: unknown) => (typeof v === 'number' ? v : 0)
    // Everything the model read plus what it wrote: the context the next turn starts from.
    scan.usage = {
      used: n(u.input_tokens) + n(u.cache_creation_input_tokens) + n(u.cache_read_input_tokens) + n(u.output_tokens),
      model: entry.message.model,
    }
  }
  const ts = entry.timestamp ? Date.parse(entry.timestamp) : undefined
  // The finish notice: a queue-operation line, or a user turn on some CLI versions.
  const raw = typeof entry.content === 'string' ? entry.content : textOf(entry.message?.content)
  if (raw.includes('<task-notification>')) {
    const taskId = tag(raw, 'task-id')
    const shell = (taskId && scan.byTask.get(taskId)) || scan.byTool.get(tag(raw, 'tool-use-id') ?? '')
    const status = tag(raw, 'status')
    if (shell && shell.status === 'running') {
      shell.status = status === 'completed' ? 'completed' : status === 'killed' ? 'stopped' : 'failed'
      shell.summary = tag(raw, 'summary')
    }
    return
  }
  const content = entry.message?.content
  if (!Array.isArray(content)) return
  for (const block of content) {
    if (block?.type === 'tool_use' && block.name === 'Bash' && block.input?.run_in_background && !scan.byTool.has(block.id)) {
      scan.byTool.set(block.id, {
        toolUseId: block.id,
        command: String(block.input.command ?? ''),
        description: typeof block.input.description === 'string' ? block.input.description : undefined,
        startedAt: ts,
        status: 'running',
      })
    } else if (block?.type === 'tool_use' && block.name === 'Artifact' && PUBLISHES.has(block.input?.action)) {
      const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined)
      scan.publishing.set(block.id, {
        title: str(block.input.title),
        file: str(block.input.file_path)?.split('/').pop(),
        url: str(block.input.url),
        // A create from a type or a copy names other artifacts too; those are not this one.
        skip: [block.input.type_url, block.input.from_url].filter((u): u is string => typeof u === 'string'),
      })
    } else if (block?.type === 'tool_result' && scan.publishing.has(block.tool_use_id)) {
      const call = scan.publishing.get(block.tool_use_id)!
      scan.publishing.delete(block.tool_use_id)
      if (block.is_error) continue
      const url = [...textOf(block.content).matchAll(ARTIFACT_URL)].map((m) => m[0]).find((u) => !call.skip.includes(u)) ?? call.url
      if (!url) continue
      const title = call.title ?? scan.artifacts.get(url)?.title ?? call.file ?? 'Artifact'
      // Re-inserting moves it to the end, so iteration order is "last published".
      scan.artifacts.delete(url)
      scan.artifacts.set(url, { url, title })
    } else if (block?.type === 'tool_use' && (block.name === 'TaskStop' || block.name === 'KillShell')) {
      const id = String(block.input?.task_id ?? block.input?.shell_id ?? block.input?.id ?? '')
      const shell = scan.byTask.get(id)
      if (shell?.status === 'running') {
        shell.status = 'stopped'
        shell.summary = 'Stopped'
      }
    } else if (block?.type === 'tool_result' && scan.byTool.has(block.tool_use_id)) {
      const shell = scan.byTool.get(block.tool_use_id)!
      const m = textOf(block.content).match(LAUNCHED)
      if (m) {
        shell.taskId = m[1]
        shell.outputPath = m[2]
        scan.byTask.set(m[1], shell)
      } else {
        // It never started (denied, or failed to launch).
        scan.byTool.delete(block.tool_use_id)
      }
    }
  }
}

/** The end of an output file; callers make sure the path is one the CLI wrote. */
async function tail(path: string) {
  try {
    const fh = await open(path, 'r')
    try {
      const { size } = await fh.stat()
      const start = Math.max(0, size - TAIL_BYTES)
      const buf = Buffer.alloc(size - start)
      await fh.read(buf, 0, buf.length, start)
      const text = buf.toString('utf8')
      // Starting mid-file, drop the partial first line.
      return start > 0 ? text.slice(text.indexOf('\n') + 1) : text
    } finally {
      await fh.close()
    }
  } catch {
    return undefined
  }
}

/**
 * Reads session context from transcripts in `projectsDir`. `tasksRoot` is the
 * CLI's temp folder, which mirrors the projects folder:
 * `<tasksRoot>/<project>/<session>/tasks/<task>.output`.
 */
export function createContextScanner(projectsDir = join(homedir(), '.claude', 'projects'), tasksRoot = `/tmp/claude-${process.getuid?.() ?? 0}`) {
  const scans = new Map<string, Scan>()

  async function locate(sessionId: string) {
    for (const dir of await readdir(projectsDir).catch(() => [] as string[])) {
      const path = join(projectsDir, dir, `${sessionId}.jsonl`)
      if (await stat(path).then(() => true, () => false)) return path
    }
    return undefined
  }

  /** Reads what was appended since the last call, up to the last complete line. Returns the bytes read. */
  async function advance(scan: Scan) {
    const fh = await open(scan.path, 'r')
    try {
      const { size } = await fh.stat()
      if (size <= scan.offset) return 0
      const buf = Buffer.alloc(size - scan.offset)
      await fh.read(buf, 0, buf.length, scan.offset)
      const end = buf.lastIndexOf(0x0a)
      if (end === -1) return 0
      for (const line of buf.subarray(0, end).toString('utf8').split('\n')) {
        // Cheap filter: most lines are irrelevant, and JSON.parse on 50 MB is not free.
        if (!RELEVANT.some((word) => line.includes(word))) continue
        try {
          apply(scan, JSON.parse(line))
        } catch {
          // A malformed line is skipped, as the CLI's own reader does.
        }
      }
      scan.offset += end + 1
      return end + 1
    } finally {
      await fh.close()
    }
  }

  /**
   * The session's background shells and artifacts, newest first, and its running foreground commands, oldest first. `live` says whether the
   * session's CLI is still running; when it is not, its shells are gone too.
   */
  /** Output files in the session's task folder that no background shell owns: the commands running in the foreground. */
  async function foreground(scan: Scan, sessionId: string): Promise<Foreground[]> {
    const dir = join(tasksRoot, basename(dirname(scan.path)), sessionId, 'tasks')
    const names = await readdir(dir).catch(() => [] as string[])
    const found = await Promise.all(
      names.map(async (name) => {
        const taskId = name.match(/^([A-Za-z0-9]+)\.output$/)?.[1]
        if (!taskId || scan.byTask.has(taskId)) return undefined
        const path = join(dir, name)
        // Subagent transcripts are linked in here too; only plain files are command output.
        const info = await lstat(path).catch(() => undefined)
        if (!info?.isFile()) return undefined
        const outputTail = await tail(path)
        return outputTail === undefined ? undefined : { taskId, startedAt: info.birthtimeMs, outputTail }
      }),
    )
    return found.filter((f) => f !== undefined).sort((a, b) => a.startedAt - b.startedAt)
  }

  async function list(
    sessionId: string,
    live: boolean,
  ): Promise<{ shells: Shell[]; foreground: Foreground[]; artifacts: Artifact[]; usage?: ContextUsage; read: number }> {
    let scan = scans.get(sessionId)
    if (!scan) {
      const path = await locate(sessionId)
      if (!path) return { shells: [], foreground: [], artifacts: [], read: 0 }
      scan = { path, offset: 0, byTool: new Map(), byTask: new Map(), publishing: new Map(), artifacts: new Map() }
      scans.set(sessionId, scan)
    }
    const read = await advance(scan)
    const shells = await Promise.all(
      [...scan.byTool.values()]
        .filter((s): s is Tracked & { taskId: string } => !!s.taskId)
        .map(async (s) => {
          const status: ShellStatus = s.status === 'running' && !live ? 'stopped' : s.status
          const { outputPath, ...shell } = s
          return {
            ...shell,
            status,
            summary: status === 'stopped' && s.status === 'running' ? 'Ended with its session' : s.summary,
            // The path comes from transcript text, so only a CLI task file is ever opened.
            outputTail: outputPath && OUTPUT_PATH.test(outputPath) ? await tail(outputPath) : undefined,
          }
        }),
    )
    shells.sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0))
    return {
      shells,
      foreground: live ? await foreground(scan, sessionId) : [],
      artifacts: [...scan.artifacts.values()].reverse(),
      usage: scan.usage,
      read,
    }
  }

  return { list }
}
