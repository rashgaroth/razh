import type { Subprocess } from 'bun'

/**
 * One interactive login shell per session, on a real PTY (Bun's native
 * `terminal` spawn option). Output is kept in a short buffer so a view that
 * attaches later, or after a reload, sees what came before.
 */

/** What a shell reports: output (the buffer when `replay`), or that it ended. */
export type TermEvent = { type: 'term-data'; sessionId: string; data: string; replay?: boolean } | { type: 'term-exit'; sessionId: string; code: number | null }

/** Characters of output kept per shell for replay. */
export const BUFFER_CHARS = 256 * 1024

type Shell = { proc: Subprocess; buffer: string }

/** Keeps the end of `text`, starting at a line when it has to cut, so a replay rarely opens mid escape sequence. */
export function trimBuffer(text: string, max = BUFFER_CHARS) {
  if (text.length <= max) return text
  const cut = text.length - max
  const line = text.indexOf('\n', cut)
  return line < 0 ? text.slice(cut) : text.slice(line + 1)
}

/** The session shells; `emit` hears every output chunk and exit. */
// ponytail: shells live until they exit or the server stops; no idle reaping or cap. Add one if idle shells pile up.
export function createTerminals(emit: (sessionId: string, event: TermEvent) => void, shellPath = process.env.SHELL || '/bin/zsh') {
  const shells = new Map<string, Shell>()

  function spawn(sessionId: string, cwd: string, cols: number, rows: number) {
    const decoder = new TextDecoder()
    const shell: Shell = {
      buffer: '',
      proc: Bun.spawn([shellPath, '-l'], {
        cwd,
        env: { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor' },
        terminal: {
          cols,
          rows,
          data(_t, bytes) {
            const data = decoder.decode(bytes, { stream: true })
            if (!data) return
            shell.buffer = trimBuffer(shell.buffer + data)
            emit(sessionId, { type: 'term-data', sessionId, data })
          },
        },
      }),
    }
    shells.set(sessionId, shell)
    void shell.proc.exited.then((code) => {
      const current = shells.get(sessionId)
      // A restart already put a new shell in its place; the view is on that one.
      if (current && current !== shell) return
      shells.delete(sessionId)
      emit(sessionId, { type: 'term-exit', sessionId, code })
    })
  }

  return {
    /** Starts the session's shell, or resizes the running one; returns its buffer to replay, if it was running. */
    open(sessionId: string, cwd: string, cols: number, rows: number): string | undefined {
      const shell = shells.get(sessionId)
      if (shell) {
        shell.proc.terminal?.resize(cols, rows)
        return shell.buffer
      }
      spawn(sessionId, cwd, cols, rows)
      return undefined
    },
    input(sessionId: string, data: string) {
      shells.get(sessionId)?.proc.terminal?.write(data)
    },
    resize(sessionId: string, cols: number, rows: number) {
      shells.get(sessionId)?.proc.terminal?.resize(cols, rows)
    },
    /** Ends the shell; its exit is emitted as usual. */
    kill(sessionId: string) {
      const shell = shells.get(sessionId)
      if (!shell) return
      shells.delete(sessionId)
      // SIGHUP, like closing a terminal window: interactive shells ignore SIGTERM.
      shell.proc.kill('SIGHUP')
    },
  }
}

/** The session shells as the rest of the server uses them. */
export type Terminals = ReturnType<typeof createTerminals>
