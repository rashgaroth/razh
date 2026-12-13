import type { Incoming } from './store'

/**
 * Where inbox messages come from. A source only delivers messages; which
 * workspace gets one is the pipeline's call. WhatsApp is one source, the
 * simulated one (`POST /api/workspaces/:id/inbox`, to try the pipeline without WhatsApp, and the tests) another.
 */

/** Hands one arriving message to the pipeline. */
export type Deliver = (message: Incoming) => void

export type InboxSource = {
  /** `whatsapp`, `simulated`, …; stored on every message it delivers. */
  kind: string
  start(deliver: Deliver): Promise<void>
  stop(): Promise<void>
}

/** A source fed by hand: `send` delivers a message as if it came from a chat. */
export function createSimulatedSource() {
  let deliver: Deliver | undefined
  return {
    kind: 'simulated',
    async start(d: Deliver) {
      deliver = d
    },
    async stop() {
      deliver = undefined
    },
    send(message: Omit<Incoming, 'source' | 'at'> & { at?: number }) {
      if (!deliver) throw new Error('The simulated inbox is not running.')
      deliver({ ...message, source: 'simulated', at: message.at ?? Date.now() })
    },
  } satisfies InboxSource & { send: unknown }
}
