import type { HistoryMessage } from '@/lib/types'

const textOf = (m: HistoryMessage) =>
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
