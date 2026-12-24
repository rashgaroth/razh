import type { Block, HistoryMessage } from '@/lib/types'

/** A message's text blocks joined, used to match an optimistic prompt to its transcript copy. */
export const textOf = (m: HistoryMessage) =>
  m.content
    .map((b) => (b.type === 'text' ? b.text : ''))
    .join('\n')
    .trim()

/**
 * The transcript on disk followed by what streamed in live since it was read.
 * Live messages that the transcript already holds are dropped: streamed ones
 * by uuid, and a user message shown optimistically (it has no uuid of its own
 * yet) by its text, once the transcript has that text after the point it was
 * sent. Without the second check, a history reload in the middle of a turn
 * (e.g. on window focus) would show the user's message twice.
 */
export function mergeTimeline(disk: HistoryMessage[], tail: HistoryMessage[]) {
  const seen = new Set(disk.map((m) => m.uuid))
  const claimed = new Set<number>()
  const delivered = (m: HistoryMessage) => {
    if (m.sentAfter === undefined) return false
    const text = textOf(m)
    for (let i = m.sentAfter; i < disk.length; i++) {
      if (!claimed.has(i) && disk[i].type === 'user' && textOf(disk[i]) === text) {
        claimed.add(i)
        return true
      }
    }
    return false
  }
  return [...disk, ...tail.filter((m) => !seen.has(m.uuid) && !delivered(m))]
}

/**
 * The optimistic prompts in `tail` that the transcript does not hold. A send
 * that fails before the CLI writes it (e.g. "Session not found.") never
 * reaches the disk, so these stay on screen instead of vanishing with the turn.
 */
export function undelivered(disk: HistoryMessage[], tail: HistoryMessage[]) {
  const local = tail.filter((m) => m.uuid.startsWith('local-'))
  return new Set(mergeTimeline(disk, local).slice(disk.length).map((m) => m.uuid))
}

/** Every tool result in `messages`, by the id of the call it answers. */
export function resultsOf(messages: HistoryMessage[]) {
  const results = new Map<string, Extract<Block, { type: 'tool_result' }>>()
  for (const m of messages) for (const b of m.content) if (b.type === 'tool_result') results.set(b.tool_use_id, b)
  return results
}
