import { readdir, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { stashImage } from './images'
import { archiveSession, deleteSession, getSessionMessages, listSessions, unarchiveSession, type SDKSessionInfo } from '@anthropic-ai/claude-agent-sdk'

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

/**
 * Reads `~/.claude/sessions/<pid>.json`, an undocumented CLI file. Best-effort:
 * any parse failure just means no live badge. Sibling `*.key` files hold peer
 * tokens and are never read.
 */
async function liveSessions(): Promise<Map<string, number>> {
  const live = new Map<string, number>()
  let files: string[]
  try {
    files = await readdir(LIVE_DIR)
  } catch {
    return live
  }
  await Promise.all(
    files
      .filter((f) => /^\d+\.json$/.test(f))
      .map(async (f) => {
        try {
          const marker = JSON.parse(await readFile(join(LIVE_DIR, f), 'utf8'))
          if (typeof marker.sessionId === 'string' && typeof marker.pid === 'number' && isAlive(marker.pid)) {
            live.set(marker.sessionId, marker.pid)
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
  return (await liveSessions()).has(sessionId)
}

export async function listAllSessions(): Promise<SessionRow[]> {
  const [sessions, live] = await Promise.all([listSessions(), liveSessions()])
  return sessions.map((s) => ({ ...s, livePid: live.get(s.sessionId) }))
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
