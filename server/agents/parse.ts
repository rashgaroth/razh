/**
 * Splits a shell command line into simple commands, enough to judge it: words
 * with their quotes taken off, where output is redirected, and the text of
 * every command substitution. Anything it does not follow (subshells, brace
 * groups, unclosed quotes) makes it give up, and the caller asks Dwi.
 */

/**
 * One word, unquoted. `dynamic` when the shell fills part of it in ($VAR,
 * $(…)), so its text is not what runs; `output` when a command's output is
 * part of it; `split` when an expansion in it is unquoted, so its value may
 * become several words.
 */
export type Word = { text: string; dynamic: boolean; output: boolean; split: boolean }

/**
 * A simple command: its words, the files its output is redirected to, those
 * its input comes from, the operator before it (`&&`, `||`, `;`, `|`, `&`, a
 * newline, or empty for the first) and how many subshells `( … )` it is in.
 */
export type Simple = { words: Word[]; writes: Word[]; reads: Word[]; sep: string; depth: number }

/** A command line: its simple commands in order, and the inner text of each command substitution in it. */
export type Line = { commands: Simple[]; substitutions: string[] }

/** Parses `s`; undefined when it uses shell syntax this does not follow. */
export function parseLine(s: string): Line | undefined {
  const r = parse(s, 0, false)
  return r && { commands: r.commands, substitutions: r.substitutions }
}

function parse(s: string, start: number, inSub: boolean): (Line & { end: number }) | undefined {
  const commands: Simple[] = []
  const substitutions: string[] = []
  let cmd: Omit<Simple, 'sep' | 'depth'> = { words: [], writes: [], reads: [] }
  let sep = ''
  let depth = 0
  let text = ''
  let has = false
  let dynamic = false
  let output = false
  let split = false
  let redirect: 'writes' | 'reads' | 'data' | undefined
  let heredocs: string[] = []

  const endWord = () => {
    if (!has) return
    const w = { text, dynamic, output, split }
    if (redirect === 'writes' || redirect === 'reads') cmd[redirect].push(w)
    else if (redirect !== 'data') cmd.words.push(w)
    redirect = undefined
    text = ''
    has = false
    dynamic = false
    output = false
    split = false
  }
  const endCommand = () => {
    endWord()
    if (cmd.words.length || cmd.writes.length || cmd.reads.length) commands.push({ ...cmd, sep, depth })
    cmd = { words: [], writes: [], reads: [] }
  }
  // `$(…)` from index i (at the `$`); returns the index after its `)`.
  const substitution = (i: number, quoted: boolean) => {
    const inner = parse(s, i + 2, true)
    if (!inner) return undefined
    substitutions.push(s.slice(i + 2, inner.end))
    has = dynamic = output = true
    split ||= !quoted
    return inner.end + 1
  }
  const backtick = (i: number, quoted: boolean) => {
    const j = s.indexOf('`', i + 1)
    if (j < 0) return undefined
    substitutions.push(s.slice(i + 1, j))
    has = dynamic = output = true
    split ||= !quoted
    return j + 1
  }

  let i = start
  while (i < s.length) {
    const c = s[i]!
    if (c === '\\') {
      if (s[i + 1] !== '\n') text += s[i + 1] ?? ''
      has = true
      i += 2
      continue
    }
    if (c === "'") {
      const j = s.indexOf("'", i + 1)
      if (j < 0) return undefined
      text += s.slice(i + 1, j)
      has = true
      i = j + 1
      continue
    }
    if (c === '"') {
      has = true
      i++
      while (i < s.length && s[i] !== '"') {
        if (s[i] === '\\') {
          text += s[i + 1] ?? ''
          i += 2
        } else if (s.startsWith('$(', i)) {
          const next = substitution(i, true)
          if (next === undefined) return undefined
          i = next
        } else if (s[i] === '`') {
          const next = backtick(i, true)
          if (next === undefined) return undefined
          i = next
        } else {
          if (s[i] === '$') dynamic = true
          text += s[i]
          i++
        }
      }
      if (i >= s.length) return undefined
      i++
      continue
    }
    if (s.startsWith('$(', i)) {
      const next = substitution(i, false)
      if (next === undefined) return undefined
      i = next
      continue
    }
    if (c === '`') {
      const next = backtick(i, false)
      if (next === undefined) return undefined
      i = next
      continue
    }
    if (c === '$') {
      // ${NAME} is a variable; any other unquoted brace is expansion this does not follow.
      const end = s[i + 1] === '{' ? s.indexOf('}', i) : i
      if (end < 0) return undefined
      dynamic = split = true
      text += s.slice(i, end + 1)
      has = true
      i = end + 1
      continue
    }
    if (c === ')' && inSub && !depth) {
      endCommand()
      return { commands, substitutions, end: i }
    }
    // A subshell opens where a command starts; a parenthesis anywhere else (a zsh glob, `case`) is not followed.
    if (c === '(' && !has && !cmd.words.length && !redirect) {
      endCommand()
      depth++
      i++
      continue
    }
    if (c === ')' && depth) {
      endCommand()
      depth--
      i++
      continue
    }
    if (c === '(' || c === ')') return undefined
    if (c === '{' || c === '}') return undefined
    if (c === '\n') {
      endCommand()
      sep = '\n'
      i++
      // Heredoc bodies are input, not commands: skip each up to its closing line.
      for (const end of heredocs) {
        for (;;) {
          const nl = s.indexOf('\n', i)
          const line = s.slice(i, nl < 0 ? s.length : nl)
          i = nl < 0 ? s.length : nl + 1
          if (line.trim() === end) break
          if (nl < 0) return undefined
        }
      }
      heredocs = []
      continue
    }
    if (c === ' ' || c === '\t') {
      endWord()
      i++
      continue
    }
    if (c === '&' && s[i + 1] === '>') {
      endWord()
      redirect = 'writes'
      i += s[i + 2] === '>' ? 3 : 2
      continue
    }
    if (c === ';' || c === '&' || c === '|') {
      endCommand()
      sep = s[i + 1] === c ? c + c : c
      i += sep.length
      continue
    }
    if (c === '>' || c === '<') {
      // A word of digits right before is the stream being redirected, not an argument.
      if (has && !dynamic && /^\d+$/.test(text)) {
        text = ''
        has = false
      } else endWord()
      if (s.startsWith('<<<', i)) {
        redirect = 'data'
        i += 3
        continue
      }
      if (s.startsWith('<<', i)) {
        i += s[i + 2] === '-' ? 3 : 2
        const m = /^\s*(['"]?)([\w.-]+)\1/.exec(s.slice(i))
        if (!m) return undefined
        heredocs.push(m[2]!)
        i += m[0].length
        continue
      }
      i++
      if (c === '>' && (s[i] === '>' || s[i] === '|')) i++
      if (s[i] === '&') {
        // >&2, <&0: one stream into another.
        i++
        while (/\d|-/.test(s[i] ?? '')) i++
        continue
      }
      redirect = c === '>' ? 'writes' : 'reads'
      continue
    }
    text += c
    has = true
    i++
  }
  if (inSub || depth || heredocs.length) return undefined
  endCommand()
  return { commands, substitutions, end: i }
}
