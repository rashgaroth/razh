/**
 * Replays captured terminal output into styled lines: carriage returns and
 * backspaces overwrite like a real terminal (so progress bars collapse to their
 * final state), "erase to end of line" is honored, and SGR codes become styles.
 * Cursor movement across lines is ignored; transcripts rarely carry it.
 */
export type Style = { fg?: string; bg?: string; bold?: boolean; dim?: boolean; italic?: boolean; underline?: boolean; inverse?: boolean }
export type Span = { text: string; style: Style }
export type Line = Span[]

/** 16 ANSI colors resolve to theme variables; 256-color and truecolor resolve to rgb(). */
function color256(n: number): string {
  if (n < 16) return `var(--term-${n})`
  if (n < 232) {
    const v = [0, 95, 135, 175, 215, 255]
    const i = n - 16
    return `rgb(${v[Math.floor(i / 36)]} ${v[Math.floor(i / 6) % 6]} ${v[i % 6]})`
  }
  const g = 8 + (n - 232) * 10
  return `rgb(${g} ${g} ${g})`
}

function applySgr(style: Style, params: number[]): Style {
  const s = { ...style }
  for (let i = 0; i < params.length; i++) {
    const p = params[i]
    if (p === 0) for (const k of Object.keys(s) as (keyof Style)[]) delete s[k]
    else if (p === 1) s.bold = true
    else if (p === 2) s.dim = true
    else if (p === 3) s.italic = true
    else if (p === 4) s.underline = true
    else if (p === 7) s.inverse = true
    else if (p === 22) s.bold = s.dim = false
    else if (p === 23) s.italic = false
    else if (p === 24) s.underline = false
    else if (p === 27) s.inverse = false
    else if (p >= 30 && p <= 37) s.fg = color256(p - 30)
    else if (p >= 90 && p <= 97) s.fg = color256(p - 90 + 8)
    else if (p === 39) delete s.fg
    else if (p >= 40 && p <= 47) s.bg = color256(p - 40)
    else if (p >= 100 && p <= 107) s.bg = color256(p - 100 + 8)
    else if (p === 49) delete s.bg
    else if (p === 38 || p === 48) {
      const key = p === 38 ? 'fg' : 'bg'
      if (params[i + 1] === 5) {
        s[key] = color256(params[i + 2] ?? 0)
        i += 2
      } else if (params[i + 1] === 2) {
        s[key] = `rgb(${params[i + 2] ?? 0} ${params[i + 3] ?? 0} ${params[i + 4] ?? 0})`
        i += 4
      }
    }
  }
  return s
}

const sameStyle = (a: Style, b: Style) => JSON.stringify(a) === JSON.stringify(b)

// eslint-disable-next-line no-control-regex
const TOKEN = /\x1b\[([0-9;?]*)([A-Za-z])|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[()][A-Za-z0-9]|\r\n|[\r\n\b]|[^\x1b\r\n\b]+|\x1b/g

export function parseTerminal(text: string): Line[] {
  const lines: Line[] = []
  let cells: { ch: string; style: Style }[] = []
  let col = 0
  let style: Style = {}

  const flush = () => {
    const line: Line = []
    for (const c of cells) {
      const last = line[line.length - 1]
      if (last && sameStyle(last.style, c.style)) last.text += c.ch
      else line.push({ text: c.ch, style: c.style })
    }
    lines.push(line)
    cells = []
    col = 0
  }

  for (const m of text.matchAll(TOKEN)) {
    const t = m[0]
    if (m[2] !== undefined) {
      if (m[2] === 'm') style = applySgr(style, m[1] ? m[1].split(';').map(Number) : [0])
      else if (m[2] === 'K' && (m[1] === '' || m[1] === '0')) cells.length = Math.min(cells.length, col)
      else if (m[2] === 'K' && m[1] === '2') cells = []
      else if (m[2] === 'G') col = Math.max(0, Number(m[1] || 1) - 1)
      continue
    }
    if (t === '\n' || t === '\r\n') flush()
    else if (t === '\r') col = 0
    else if (t === '\b') col = Math.max(0, col - 1)
    else if (t[0] === '\x1b') continue
    else
      for (const ch of t) {
        while (cells.length < col) cells.push({ ch: ' ', style: {} })
        cells[col++] = { ch, style }
      }
  }
  if (cells.length || lines.length === 0) flush()
  // A trailing newline leaves an empty last line, as a terminal would; drop it.
  while (lines.length > 1 && lines[lines.length - 1].length === 0) lines.pop()
  return lines
}
