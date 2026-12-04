import type { HistoryMessage } from '@/lib/types'

/**
 * Find in a session, the way an editor's find works: plain text, whole words
 * or a regular expression, with or without case. Matches are counted on the
 * messages' text, so every match counts even while its row is scrolled away.
 */

export type FindOptions = { matchCase: boolean; wholeWord: boolean; regex: boolean }

/** A match: the row it is in (an index into the listed messages) and which one it is within that row. */
export type Match = { row: number; nth: number }

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The search as a global RegExp, or why it is not one. Empty input finds nothing. */
export function findPattern(query: string, o: FindOptions): { re?: RegExp; error?: string } {
  if (!query) return {}
  const source = o.regex ? query : escape(query)
  try {
    return { re: new RegExp(o.wholeWord ? `\\b(?:${source})\\b` : source, o.matchCase ? 'g' : 'gi') }
  } catch {
    return { error: 'Not a valid regular expression' }
  }
}

/** How often `re` matches `text`; an empty match moves on one character, so a pattern like `a*` cannot loop. */
export function countIn(text: string, re: RegExp) {
  let n = 0
  re.lastIndex = 0
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m[0] === '') re.lastIndex++
    else n++
  }
  return n
}

/** The text of a message as it reads in the chat: its text blocks. Tool calls and results stay out. */
export const messageText = (m: HistoryMessage) =>
  m.content
    .filter((b) => b.type === 'text')
    .map((b) => (b as { text: string }).text)
    .join('\n')

/** Every match in the listed messages, in reading order. */
export function findMatches(rows: HistoryMessage[], re: RegExp | undefined): Match[] {
  if (!re) return []
  const out: Match[] = []
  rows.forEach((m, row) => {
    const n = countIn(messageText(m), re)
    for (let nth = 0; nth < n; nth++) out.push({ row, nth })
  })
  return out
}

/** The match to start on: the first at or after the row in view, else the first. */
export const startAt = (matches: Match[], fromRow: number) => Math.max(0, matches.findIndex((m) => m.row >= fromRow))
