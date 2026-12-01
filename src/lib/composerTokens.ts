/**
 * Text logic for the composer: which `/command` or `@path` token the caret is
 * in, how to split the text for highlighting, and the `/plan` switch.
 */

export type Trigger = { kind: '/' | '@'; query: string; start: number; end: number }

/** A token starts at the beginning of the text or after whitespace, so emails and paths like a/b never trigger. */
const startsToken = (text: string, i: number) => i === 0 || /\s/.test(text[i - 1])

/** The `/` or `@` token the caret sits in, if any. */
export function triggerAt(text: string, caret: number): Trigger | undefined {
  let start = caret
  while (start > 0 && !/\s/.test(text[start - 1])) start--
  const kind = text[start]
  if ((kind !== '/' && kind !== '@') || !startsToken(text, start)) return undefined
  let end = caret
  while (end < text.length && !/\s/.test(text[end])) end++
  const query = text.slice(start + 1, caret)
  // A second `/` means a path (`/usr/bin`), not a command.
  if (kind === '/' && query.includes('/')) return undefined
  return { kind, query, start, end }
}

/** Replaces the trigger's token with `value` plus a space; returns the new text and caret. */
export function insertToken(text: string, trigger: Trigger, value: string) {
  const before = text.slice(0, trigger.start)
  const after = text.slice(trigger.end).replace(/^ /, '')
  const inserted = `${trigger.kind}${value} `
  return { text: before + inserted + after, caret: before.length + inserted.length }
}

export type Segment = {
  text: string
  kind?: 'command' | 'plan' | 'mention' | 'image' | 'list' | 'bold' | 'italic' | 'strike' | 'code'
}

/** The marker a pasted image leaves in the text, as the CLI writes it. */
export const imageMarker = (n: number) => `[Image #${n}]`
const MARKER = /\[Image #(\d+)\]/g

/** Image numbers in the order their markers appear, each once. */
export function markersIn(text: string) {
  return [...new Set([...text.matchAll(MARKER)].map((m) => Number(m[1])))]
}

/** The image marker the caret is inside or right after, if any. */
export function markerAt(text: string, caret: number) {
  for (const m of text.matchAll(MARKER)) {
    if (caret > m.index && caret <= m.index + m[0].length) return { n: Number(m[1]), start: m.index, end: m.index + m[0].length }
  }
  return undefined
}

/** WhatsApp-style emphasis: the marker hugs non-space text and is not part of a word (so snake_case stays plain). */
const wrapped = (c: string) => `(?<![\\w${c}])\\${c}(?=\\S)[^${c}\\n]*?\\S\\${c}(?![\\w${c}])`
const LIST = /^([ \t]*)([-*•]|\d+[.)])[ \t]/
const INLINE = new RegExp(
  [
    '(\\[Image #\\d+\\])',
    '(`[^`\\n]+`)',
    `(${wrapped('*')})`,
    `(${wrapped('_')})`,
    `(${wrapped('~')})`,
    '(?<=^|\\s)([/@]\\S+)',
  ].join('|'),
  'g',
)
const INLINE_KIND = ['image', 'code', 'bold', 'italic', 'strike'] as const

/**
 * Splits text into plain runs and highlighted tokens: list markers, image
 * markers, `code`, *bold*, _italic_, ~strike~, known commands, `/plan` and
 * `@` mentions. Emphasis keeps its marker characters in the token.
 */
export function segments(text: string, isCommand: (name: string) => boolean): Segment[] {
  const out: Segment[] = []
  const plain = (t: string) => {
    if (!t) return
    const prev = out[out.length - 1]
    if (prev && !prev.kind) prev.text += t
    else out.push({ text: t })
  }
  text.split('\n').forEach((line, i) => {
    if (i > 0) plain('\n')
    const list = line.match(LIST)
    let last = 0
    if (list) {
      plain(list[1])
      out.push({ text: list[2], kind: 'list' })
      last = list[1].length + list[2].length
    }
    const base = last
    for (const m of line.slice(base).matchAll(INLINE)) {
      const at = base + m.index
      const group = m.slice(1).findIndex((g) => g !== undefined)
      const token = m[0]
      const kind: Segment['kind'] =
        group < INLINE_KIND.length
          ? INLINE_KIND[group]
          : token === '/plan'
            ? 'plan'
            : token[0] === '/'
              ? isCommand(token.slice(1))
                ? 'command'
                : undefined
              : token.length > 1
                ? 'mention'
                : undefined
      if (!kind) continue
      plain(line.slice(last, at))
      out.push({ text: token, kind })
      last = at + token.length
    }
    plain(line.slice(last))
  })
  return out
}

/**
 * Shift+Enter inside a list item: the next item's prefix (`- `, `2. `), or the
 * empty item removed to end the list. Undefined outside a list.
 */
export function continueList(text: string, caret: number) {
  const lineStart = text.lastIndexOf('\n', caret - 1) + 1
  const line = text.slice(lineStart, caret)
  const m = line.match(/^([ \t]*)([-*•]|(\d+)([.)]))[ \t]+(.*)$/)
  if (!m) return undefined
  if (!m[5].trim() && text.slice(caret, text.indexOf('\n', caret) === -1 ? undefined : text.indexOf('\n', caret)).trim() === '') {
    // An empty item ends the list, like a doc editor.
    return { text: text.slice(0, lineStart) + text.slice(caret), caret: lineStart }
  }
  const next = m[3] ? `${Number(m[3]) + 1}${m[4]}` : m[2]
  const insert = `\n${m[1]}${next} `
  return { text: text.slice(0, caret) + insert + text.slice(caret), caret: caret + insert.length }
}

/** WhatsApp emphasis to Markdown before sending: *bold* to **bold**, ~strike~ to ~~strike~~ (_italic_ already is). Code spans stay as typed. */
export function toMarkdown(text: string) {
  return text
    .split(/(`[^`\n]+`)/)
    .map((part, i) =>
      i % 2
        ? part
        : part
            .replace(new RegExp(wrapped('*'), 'g'), (t) => `*${t}*`)
            .replace(new RegExp(wrapped('~'), 'g'), (t) => `~${t}~`),
    )
    .join('')
}

const PLAN = /(^|\s)\/plan(?=\s|$)/

export const hasPlan = (text: string) => PLAN.test(text)

/** Removes every `/plan` token and the space it leaves behind. */
export function stripPlan(text: string) {
  return text
    .replace(/(^|\s)\/plan(?=\s|$)/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
}
