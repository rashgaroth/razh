/**
 * A small shell lexer for coloring a command the way zsh-syntax-highlighting
 * or fish would: the command word, flags, strings, operators, variables,
 * comments and heredoc bodies. It never runs or validates anything; when in
 * doubt a piece stays plain text.
 */
export type ShellKind = 'command' | 'flag' | 'string' | 'operator' | 'variable' | 'comment' | 'heredoc' | 'text'
export type ShellToken = { text: string; kind: ShellKind }

const OPERATOR = /^(?:\d?>>?&?\d?|&&|\|\||\|&?|;;?|<<<|<(?!<)|&(?!&)|\$\(|`|\(|\))/
/** Words after which the next word is still a command. */
const PREFIX = new Set(['sudo', 'env', 'time', 'nohup', 'exec', 'command', 'builtin', 'then', 'do', 'else', 'if', 'while', 'until', '!', 'xargs'])

export function tokenizeShell(src: string): ShellToken[] {
  const out: ShellToken[] = []
  const push = (text: string, kind: ShellKind) => {
    const last = out[out.length - 1]
    if (last && last.kind === kind && kind === 'text') last.text += text
    else out.push({ text, kind })
  }
  let i = 0
  let commandNext = true
  const heredocs: string[] = []

  while (i < src.length) {
    const rest = src.slice(i)
    const ch = src[i]

    if (ch === '\n') {
      push('\n', 'text')
      i++
      commandNext = true
      // Heredoc bodies start on the line after their marker and end at a line holding only the delimiter.
      while (heredocs.length) {
        const word = heredocs.shift()!
        const end = src.slice(i).search(new RegExp(`^\\s*${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'm'))
        const body = end === -1 ? src.slice(i) : src.slice(i, i + end)
        if (body) push(body, 'heredoc')
        i += body.length
        if (end !== -1) {
          const line = src.slice(i).match(/^[^\n]*/)![0]
          push(line, 'operator')
          i += line.length
        }
      }
      continue
    }
    if (/\s/.test(ch)) {
      const ws = rest.match(/^[^\S\n]+/)![0]
      push(ws, 'text')
      i += ws.length
      continue
    }
    if (ch === '#' && (i === 0 || /\s/.test(src[i - 1]))) {
      const c = rest.match(/^[^\n]*/)![0]
      push(c, 'comment')
      i += c.length
      continue
    }
    const here = rest.match(/^<<-?\s*(['"]?)([A-Za-z_][\w-]*)\1/)
    if (here) {
      heredocs.push(here[2])
      push(here[0], 'operator')
      i += here[0].length
      continue
    }
    const op = rest.match(OPERATOR)
    if (op) {
      push(op[0], 'operator')
      i += op[0].length
      // Redirections take a file next; everything else starts a new command.
      commandNext = !/[<>]/.test(op[0]) && op[0] !== ')'
      continue
    }
    if (ch === "'" || ch === '"') {
      // Unterminated quotes run to the end, which is what a shell would wait for.
      const m = ch === "'" ? rest.match(/^'[^']*'?/) : rest.match(/^"(?:[^"\\]|\\.)*"?/s)
      push(m![0], 'string')
      i += m![0].length
      commandNext = false
      continue
    }
    if (ch === '$') {
      const v = rest.match(/^\$(?:\{[^}]*\}|[A-Za-z_]\w*|[0-9@#?$!*-])/)
      if (v) {
        push(v[0], 'variable')
        i += v[0].length
        commandNext = false
        continue
      }
    }

    // A bare word: up to whitespace, a quote, or an operator character.
    const word = rest.match(/^(?:\\.|[^\s'"|&;<>()`$])+/)?.[0] ?? ch
    i += word.length
    if (commandNext && /^[A-Za-z_]\w*=/.test(word)) {
      push(word, 'variable') // VAR=value before a command
    } else if (commandNext) {
      push(word, 'command')
      commandNext = PREFIX.has(word)
    } else if (/^--?[A-Za-z0-9]/.test(word)) {
      push(word, 'flag')
    } else {
      push(word, 'text')
    }
  }
  return out
}

/**
 * The part of a shell command worth showing: the first line, without a leading
 * `cd <dir> &&` (most agent commands start that way, so it would make every chip
 * look alike) and with home paths shortened.
 */
export function commandHint(command: string) {
  const line = command.split('\n')[0].replace(/^\s*cd\s+("[^"]*"|'[^']*'|\S+)\s*(&&|;)\s*/, '')
  return line.replace(/\/Users\/[^/\s'"]+/g, '~')
}
