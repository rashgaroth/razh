import type { ServerWebSocket } from 'bun'
import { terminals } from '../app'
import { termTopic } from '../events'
import type { TermEvent } from '../term/pty'
import { isDir } from './validate'

/**
 * The Terminal tab's shell over the live socket: open (or attach to) the
 * session's shell, type into it, resize it, leave it running, or end it.
 * The socket is already behind the token and origin check in `handler.ts`.
 */

/** Keystrokes and pastes; a paste past this goes in pieces from the browser anyway. */
const MAX_INPUT = 64 * 1024

/** A message from the Terminal tab; `sessionId` is checked by the socket before it gets here. */
export type TermMessage = { sessionId: string } & (
  | { type: 'term-open'; cwd: unknown; cols: unknown; rows: unknown }
  | { type: 'term-input'; data: unknown }
  | { type: 'term-resize'; cols: unknown; rows: unknown }
  | { type: 'term-detach' | 'term-kill' }
)

const isSize = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 2 && (v as number) <= 500

/** Handles one `term-*` message; anything malformed is dropped, like the rest of the socket. */
export function onTerminalMessage(ws: ServerWebSocket<undefined>, msg: TermMessage) {
  const { sessionId } = msg
  switch (msg.type) {
    case 'term-open': {
      if (typeof msg.cwd !== 'string' || !msg.cwd.startsWith('/') || !isDir(msg.cwd) || !isSize(msg.cols) || !isSize(msg.rows)) return
      ws.subscribe(termTopic(sessionId))
      let buffer: string | undefined
      try {
        buffer = terminals.open(sessionId, msg.cwd, msg.cols, msg.rows)
      } catch (err) {
        // A folder the shell cannot enter (or one gone since the check) makes the spawn throw; unhandled, it would end the server.
        ws.send(JSON.stringify({ type: 'term-data', sessionId, data: `\r\nThe shell could not start here: ${err instanceof Error ? err.message : String(err)}\r\n` } satisfies TermEvent))
        ws.send(JSON.stringify({ type: 'term-exit', sessionId, code: null } satisfies TermEvent))
        return
      }
      if (buffer !== undefined) ws.send(JSON.stringify({ type: 'term-data', sessionId, data: buffer, replay: true } satisfies TermEvent))
      return
    }
    case 'term-input':
      if (typeof msg.data === 'string' && msg.data.length <= MAX_INPUT) terminals.input(sessionId, msg.data)
      return
    case 'term-resize':
      if (isSize(msg.cols) && isSize(msg.rows)) terminals.resize(sessionId, msg.cols, msg.rows)
      return
    case 'term-detach':
      ws.unsubscribe(termTopic(sessionId))
      return
    case 'term-kill':
      terminals.kill(sessionId)
      return
  }
}
