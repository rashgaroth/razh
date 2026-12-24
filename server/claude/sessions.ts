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
  getSubagentMessages,
  listSessions,
  unarchiveSession,
  type SDKSessionInfo,
  type SessionMessage,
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

type Holder = { pid: number; /** A child of this server: one of RAZH's own runs, never "open elsewhere". */ ours: boolean }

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
            live.set(marker.sessionId, { pid: marker.pid, ours: parentOf.get(marker.pid) === process.pid })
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

export async function listAllSessions(): Promise<SessionRow[]> {
  const [sessions, live] = await Promise.all([listSessions(), holders()])
  return sessions.map((s) => {
    const h = live.get(s.sessionId)
    return { ...s, livePid: h && !h.ours ? h.pid : undefined }
  })
}

const MAX_TOOL_RESULT = 16_000

export type Block = { type: string; [k: string]: unknown }

/** An inline base64 image block's id in the image store, if it is one. */
function stashBlock(block: Block) {
  const source = block.source as { type?: string; media_type?: unknown; data?: unknown } | undefined
  return source?.type === 'base64' ? stashImage(source.media_type, source.data) : undefined
}

/** Drops payload the UI never shows (thinking signatures, huge tool output); images a tool returned keep their ids. */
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
    const images = Array.isArray(content) ? content.filter((c: Block) => c.type === 'image').map(stashBlock).filter((id) => id !== undefined) : []
    return {
      type: 'tool_result',
      tool_use_id: block.tool_use_id,
      is_error: block.is_error ?? false,
      content: text.length > MAX_TOOL_RESULT ? `${text.slice(0, MAX_TOOL_RESULT)}\n… truncated` : text,
      ...(images.length > 0 && { images }),
    }
  }
  if (block.type === 'image') {
    const id = stashBlock(block)
    return id ? { type: 'image', id } : { type: 'image' }
  }
  // PDFs keep only their name; the bytes stay in the transcript. Pasted text keeps its text, for the chip to open.
  if (block.type === 'document') {
    const source = block.source as { type?: unknown; media_type?: unknown; data?: unknown } | undefined
    const text = source?.type === 'text' && typeof source.data === 'string' ? source.data : undefined
    return { type: 'document', title: typeof block.title === 'string' ? block.title : undefined, mediaType: source?.media_type, ...(text !== undefined && { text }) }
  }
  return block
}

/** A transcript row as the chat reads it: its blocks slimmed, a plain string turned into one text block. */
function toHistory(m: SessionMessage) {
  const msg = m.message as { role?: string; model?: string; content?: string | Block[] }
  const content = typeof msg.content === 'string' ? [{ type: 'text', text: msg.content }] : (msg.content ?? [])
  return { uuid: m.uuid, type: m.type, model: msg.model, content: content.map(slimBlock) }
}

export async function readSessionMessages(sessionId: string) {
  const messages = await getSessionMessages(sessionId)
  return messages.filter((m) => m.parent_tool_use_id === null).map(toHistory)
}

/** A subagent's own conversation, from `subagents/agent-<id>.jsonl` beside the session's transcript. */
export async function readSubagentMessages(sessionId: string, agentId: string, dir?: string) {
  return (await getSubagentMessages(sessionId, agentId, { dir })).map(toHistory)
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
