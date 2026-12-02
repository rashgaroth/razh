import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { stashImage } from '../core/images'
import { moveToTrash } from '../core/trash'
import {
  archiveSession,
  deleteSession,
  getSessionInfo,
  getSessionMessages,
  listSessions,
  unarchiveSession,
  type SDKSessionInfo,
} from '@anthropic-ai/claude-agent-sdk'

export type SessionRow = SDKSessionInfo & {
  /** PID of a Claude Code process outside this app that currently holds the session. */
  livePid?: number
}

const LIVE_DIR = join(homedir(), '.claude', 'sessions')

function isAlive(pid: number) {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** Parent pid of every running process, from one `ps` call. */
function parents() {
  const map = new Map<number, number>()
  const out = Bun.spawnSync(['ps', '-axo', 'pid=,ppid=']).stdout.toString()
  for (const line of out.split('\n')) {
    const [pid, ppid] = line.trim().split(/\s+/).map(Number)
    if (pid) map.set(pid, ppid)
  }
  return map
}

type Holder = { pid: number; busy: boolean; /** A child of this server: a run from an earlier reload that RAZH lost track of. */ ours: boolean }

/**
 * Reads `~/.claude/sessions/<pid>.json`, an undocumented CLI file. Best-effort:
 * any parse failure just means no live badge. Sibling `*.key` files hold peer
 * tokens and are never read.
 */
async function holders(): Promise<Map<string, Holder>> {
  const live = new Map<string, Holder>()
  let files: string[]
  try {
    files = await readdir(LIVE_DIR)
  } catch {
    return live
  }
  const parentOf = parents()
  await Promise.all(
    files
      .filter((f) => /^\d+\.json$/.test(f))
      .map(async (f) => {
        try {
          const marker = JSON.parse(await readFile(join(LIVE_DIR, f), 'utf8'))
          if (typeof marker.sessionId === 'string' && typeof marker.pid === 'number' && isAlive(marker.pid)) {
            live.set(marker.sessionId, { pid: marker.pid, busy: marker.status === 'busy', ours: parentOf.get(marker.pid) === process.pid })
          }
        } catch {
          // Ignore malformed or concurrently rewritten markers.
        }
      }),
  )
  return live
}

/** Whether a Claude Code process outside this app holds the session right now. */
export async function isLiveElsewhere(sessionId: string) {
  const h = (await holders()).get(sessionId)
  return !!h && !h.ours
}

/**
 * Runs this server started before a reload (`bun --watch` restarts in the same
 * process, so their CLI children live on, untracked). They are RAZH's own, not
 * a terminal's: never shown as open elsewhere, and ended once idle or when the
 * session is sent to again.
 */
export async function strays() {
  return [...(await holders())].filter(([, h]) => h.ours).map(([sessionId, h]) => ({ sessionId, ...h }))
}

/** Ends a stray run and waits for it to exit, so a new run does not race it on the transcript. */
export async function endStray(pid: number) {
  try {
    process.kill(pid, 'SIGTERM')
  } catch {
    return
  }
  for (let i = 0; i < 30 && isAlive(pid); i++) await Bun.sleep(100)
  if (isAlive(pid)) process.kill(pid, 'SIGKILL')
}

export async function listAllSessions(): Promise<SessionRow[]> {
  const [sessions, live] = await Promise.all([listSessions(), holders()])
  return sessions.map((s) => {
    const h = live.get(s.sessionId)
    return { ...s, livePid: h && !h.ours ? h.pid : undefined }
  })
}

const MAX_TOOL_RESULT = 16_000

export type Block = { type: string; [k: string]: unknown }

/** Drops payload the UI never shows (thinking signatures, huge tool output). */
export function slimBlock(block: Block): Block {
  if (block.type === 'thinking') return { type: 'thinking', thinking: block.thinking }
  if (block.type === 'redacted_thinking') return { type: 'thinking', thinking: '' }
  if (block.type === 'tool_result') {
    const content = block.content
    const text =
      typeof content === 'string'
        ? content
        : Array.isArray(content)
          ? content.map((c: Block) => (c.type === 'text' ? c.text : `[${c.type}]`)).join('\n')
          : ''
    return {
      type: 'tool_result',
      tool_use_id: block.tool_use_id,
      is_error: block.is_error ?? false,
      content: text.length > MAX_TOOL_RESULT ? `${text.slice(0, MAX_TOOL_RESULT)}\n… truncated` : text,
    }
  }
  if (block.type === 'image') {
    const source = block.source as { type?: string; media_type?: unknown; data?: unknown } | undefined
    const id = source?.type === 'base64' ? stashImage(source.media_type, source.data) : undefined
    return id ? { type: 'image', id } : { type: 'image' }
  }
  // PDFs keep only their name; the bytes stay in the transcript.
  if (block.type === 'document') {
    const source = block.source as { media_type?: unknown } | undefined
    return { type: 'document', title: typeof block.title === 'string' ? block.title : undefined, mediaType: source?.media_type }
  }
  return block
}

export async function readSessionMessages(sessionId: string) {
  const messages = await getSessionMessages(sessionId)
  return messages
    .filter((m) => m.parent_tool_use_id === null)
    .map((m) => {
      const msg = m.message as { role?: string; model?: string; content?: string | Block[] }
      const content = typeof msg.content === 'string' ? [{ type: 'text', text: msg.content }] : (msg.content ?? [])
      return { uuid: m.uuid, type: m.type, model: msg.model, content: content.map(slimBlock) }
    })
}

/**
 * Archive keeps the transcript and marks it beside the file; delete removes the
 * transcript and its subagent folder. A prompt sent later unarchives a session.
 */
export function manageSession(sessionId: string, action: 'archive' | 'unarchive' | 'delete') {
  if (action === 'archive') return archiveSession(sessionId)
  if (action === 'unarchive') return unarchiveSession(sessionId)
  return deleteSession(sessionId)
}

/** A Claude session's transcript and its subagent folder, in whichever project folder holds it. */
async function transcriptFiles(sessionId: string, home = homedir()) {
  const root = join(home, '.claude', 'projects')
  for (const dir of await readdir(root).catch(() => [])) {
    const file = join(root, dir, `${sessionId}.jsonl`)
    if (existsSync(file)) return [file, join(root, dir, sessionId)].filter((p) => existsSync(p))
  }
  return []
}

/**
 * Erases a session's conversation but keeps the session: the transcript (and
 * its subagent folder) moves to the Trash, and the next message starts a fresh
 * transcript under the same id. Returns the folder the session ran in.
 */
export async function resetSession(sessionId: string, { home }: { home?: string } = {}) {
  const files = await transcriptFiles(sessionId, home)
  if (!files.length) throw new Error('Session not found.')
  const cwd = (await getSessionInfo(sessionId).catch(() => undefined))?.cwd
  for (const f of files) await moveToTrash(f, { home })
  return { cwd }
}
