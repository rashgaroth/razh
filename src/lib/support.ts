import type { Block, HistoryMessage } from './types'

/**
 * What the support panel reads from a session's messages: the latest thinking
 * and the files the agent touched. (Shells and artifacts come from the server,
 * which reads the whole transcript.)
 */
type ToolUse = Extract<Block, { type: 'tool_use' }>
type ToolResult = Extract<Block, { type: 'tool_result' }>

const toolUses = (messages: HistoryMessage[]) =>
  messages.flatMap((m) => m.content.filter((b): b is ToolUse => b.type === 'tool_use'))

export type Thinking = { thoughts: string[]; model?: string; latest: boolean }

/**
 * The thinking of the most recent assistant turn that has any. `latest` is
 * false when the user has prompted since (it belongs to an earlier turn).
 */
export function latestThinking(messages: HistoryMessage[]): Thinking | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]
    if (m.type !== 'assistant') continue
    const thoughts = m.content.flatMap((b) => (b.type === 'thinking' && b.thinking.trim() ? [b.thinking] : []))
    if (!thoughts.length) continue
    // A turn's thinking can span several messages; gather the run back to the last user prompt.
    for (let j = i - 1; j >= 0 && !isPrompt(messages[j]); j--) {
      for (const b of [...messages[j].content].reverse()) if (b.type === 'thinking' && b.thinking.trim()) thoughts.unshift(b.thinking)
    }
    return { thoughts, model: m.model, latest: !messages.slice(i + 1).some(isPrompt) }
  }
  return undefined
}

const isPrompt = (m: HistoryMessage) => m.type === 'user' && m.content.some((b) => b.type === 'text' && b.text.trim())

export type FileTouch = { path: string; calls: ToolUse[]; failed: number }

const EDITS = new Set(['Edit', 'MultiEdit', 'Write'])

/** Files changed in the session, most recently touched first, with the calls that changed them. */
export function fileTouches(messages: HistoryMessage[], results: Map<string, ToolResult>): FileTouch[] {
  const byPath = new Map<string, FileTouch>()
  const touch = (path: string, call: ToolUse) => {
    const entry = byPath.get(path) ?? { path, calls: [], failed: 0 }
    byPath.delete(path)
    entry.calls.push(call)
    if (results.get(call.id)?.is_error) entry.failed++
    byPath.set(path, entry)
  }
  for (const b of toolUses(messages)) {
    if (EDITS.has(b.name) && typeof b.input.file_path === 'string') touch(b.input.file_path, b)
    else if (Array.isArray(b.input.changes)) {
      // Codex: one call can change several files; each file keeps only its own change.
      for (const c of b.input.changes as { path?: unknown }[]) {
        if (typeof c.path === 'string') touch(c.path, { ...b, input: { ...b.input, changes: [c] } })
      }
    }
  }
  return [...byPath.values()].reverse()
}
