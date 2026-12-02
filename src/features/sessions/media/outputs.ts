import type { Block, HistoryMessage } from '@/lib/types'

/**
 * Media the agent made or pointed to: images, video, audio and PDFs whose
 * paths (or http(s) URLs) appear in its replies or that it wrote with Write.
 * The chat draws them under the message that names them; the context panel
 * lists them all as Output.
 */
export type MediaKind = 'image' | 'video' | 'audio' | 'pdf'
export type Output = { path: string; kind: MediaKind; name: string; remote: boolean }

const KINDS: Record<string, MediaKind> = {
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  gif: 'image',
  webp: 'image',
  avif: 'image',
  svg: 'image',
  bmp: 'image',
  mp4: 'video',
  m4v: 'video',
  mov: 'video',
  webm: 'video',
  mp3: 'audio',
  wav: 'audio',
  m4a: 'audio',
  aac: 'audio',
  ogg: 'audio',
  oga: 'audio',
  flac: 'audio',
  opus: 'audio',
  pdf: 'pdf',
}
const EXT = Object.keys(KINDS).join('|')

export function mediaKind(path: string): MediaKind | undefined {
  const clean = path.split(/[?#]/)[0]
  return KINDS[clean.slice(clean.lastIndexOf('.') + 1).toLowerCase()]
}

/** `![alt](target)`: Markdown draws these itself, so they are not listed again. */
const MD_IMAGE = /!\[[^\]]*\]\([^)]*\)/g
/** A fenced block, closed or still streaming: code and data (SQL rows, JSON, logs) name files the reply does not point to. */
const FENCE = /^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1[ \t]*$|(?![\s\S]))/gm
const MD_LINK = /\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g
const CODE = /`([^`\n]+)`/g
/** An absolute or home folder, ending in `/`: bare file names after it ("in `/tmp/x/`: `a.png`, `b.png`") live there. */
const DIR = /(?:^|[\s`("'])((?:~\/|\/)[^\s`"'()<>[\]]*\/)(?=$|[\s`)"'.,;:])/g
const BARE = new RegExp(`(?:^|[\\s("'\\[])((?:https?://|~/|\\.{1,2}/|/)?[^\\s"'\`()<>\\[\\]]+\\.(?:${EXT}))(?=$|[\\s)"'.,;:!?\\]])`, 'gi')

/** Joins a relative path onto `cwd`, resolving `.` and `..`. */
function resolve(cwd: string, rel: string) {
  const parts = `${cwd}/${rel}`.split('/')
  const out: string[] = []
  for (const p of parts) {
    if (p === '..') out.pop()
    else if (p && p !== '.') out.push(p)
  }
  return `/${out.join('/')}`
}

/** One path or URL as an output, resolved against `cwd`; undefined when it is not media. */
export function toOutput(raw: string, cwd?: string): Output | undefined {
  const token = raw.trim().replace(/[.,;:!?]+$/, '').replace(/^file:\/\//, '')
  const kind = mediaKind(token)
  if (!kind) return undefined
  const remote = /^https?:\/\//i.test(token)
  // Other schemes (data:, s3:, ...) are not files we can open.
  if (!remote && /^[a-z][\w+.-]*:/i.test(token)) return undefined
  let path = token
  if (!remote && !token.startsWith('/') && !token.startsWith('~/')) {
    // A relative path only means something next to the session's folder.
    if (!cwd) return undefined
    path = resolve(cwd, token)
  }
  const base = path.split(/[?#]/)[0].split('/').pop() || path
  let name = base
  try {
    name = decodeURIComponent(base)
  } catch {
    // A stray % is part of the name.
  }
  return { path, kind, name, remote }
}

/** Media named in one piece of assistant text, in order of first mention. */
export function outputsIn(text: string, cwd?: string): Output[] {
  const hits: { at: number; raw: string }[] = []
  // Blanking keeps every offset, so hits from the three passes sort by where they appear.
  const blank = (s: string) => ' '.repeat(s.length)
  const prose = text.replace(FENCE, blank).replace(MD_IMAGE, blank)
  // Code spans may hold paths with spaces; everything else is matched token by token.
  for (const m of prose.matchAll(CODE)) if (mediaKind(m[1].trim())) hits.push({ at: m.index, raw: m[1] })
  for (const m of prose.matchAll(MD_LINK)) hits.push({ at: m.index, raw: m[1] })
  for (const m of prose.replace(CODE, blank).matchAll(BARE)) hits.push({ at: m.index, raw: m[1] })
  const dirs = [...prose.matchAll(DIR)].map((m) => ({ at: m.index, dir: m[1] }))
  const found = new Map<string, Output>()
  for (const { at, raw } of hits.sort((a, b) => a.at - b.at)) {
    // A bare name follows the last folder named before it; with none, it sits in the session folder.
    const dir = raw.includes('/') ? undefined : dirs.findLast((d) => d.at < at)?.dir
    const o = toOutput(dir ? dir + raw.trim() : raw, cwd)
    if (o && !found.has(o.path)) found.set(o.path, o)
  }
  return [...found.values()]
}

type ToolUse = Extract<Block, { type: 'tool_use' }>

/**
 * Every output of a session, each once where it was last named: the newest
 * message first, and within a message in the order it names them.
 */
export function sessionOutputs(messages: HistoryMessage[], cwd?: string): Output[] {
  const latest = new Map<string, { o: Output; message: number; order: number }>()
  messages.forEach((m, message) => {
    if (m.type !== 'assistant') return
    let order = 0
    const put = (o: Output) => {
      latest.delete(o.path)
      latest.set(o.path, { o, message, order: order++ })
    }
    for (const b of m.content) {
      if (b.type === 'text') outputsIn(b.text, cwd).forEach(put)
      else if (b.type === 'tool_use' && (b as ToolUse).name === 'Write' && typeof b.input.file_path === 'string') {
        const o = toOutput(b.input.file_path, cwd)
        if (o) put(o)
      }
    }
  })
  return [...latest.values()].sort((a, b) => b.message - a.message || a.order - b.order).map((x) => x.o)
}
