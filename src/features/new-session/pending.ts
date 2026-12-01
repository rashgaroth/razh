import type { NewSessionOptions } from '@/features/sessions/useLiveSession'
import type { Provider } from '@/lib/types'

export type PendingSession = NewSessionOptions & { sessionId: string; provider: Provider; prompt: string; createdAt: number }

/**
 * Sessions created in this tab that have no transcript on disk yet. The chat
 * view sends the first prompt itself (so it sees every streamed event), and
 * shows the pending entry until the session list picks the real one up.
 */
const pending = new Map<string, PendingSession & { sent: boolean }>()

export function addPending(p: PendingSession) {
  pending.set(p.sessionId, { ...p, sent: false })
}

export function getPending(sessionId?: string) {
  return sessionId ? pending.get(sessionId) : undefined
}

/** Returns the first prompt once; later calls return undefined. A session opened without one (Clear) waits for the composer. */
export function takePrompt(sessionId: string) {
  const p = pending.get(sessionId)
  if (!p || p.sent || !p.prompt) return undefined
  p.sent = true
  return p
}

/** The options of a session created without a first prompt, once, for the first message typed into it. */
export function takeNewSession(sessionId: string) {
  const p = pending.get(sessionId)
  if (!p || p.sent) return undefined
  p.sent = true
  return p
}
