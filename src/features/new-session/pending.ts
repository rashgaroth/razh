import { useSyncExternalStore } from 'react'
import type { NewSessionOptions } from '@/features/sessions/useLiveSession'
import type { Provider, SessionRow } from '@/lib/types'

export type PendingSession = NewSessionOptions & { sessionId: string; provider: Provider; prompt: string; createdAt: number }

/**
 * Sessions created in this tab that have no transcript on disk yet. The chat
 * view sends the first prompt itself (so it sees every streamed event), and
 * shows the pending entry until the session list picks the real one up.
 */
const pending = new Map<string, PendingSession & { sent: boolean }>()

/** Newest first, rebuilt only when a session is added, so it is a stable snapshot for React. */
let list: PendingSession[] = []
const listeners = new Set<() => void>()

export function addPending(p: PendingSession) {
  pending.set(p.sessionId, { ...p, sent: false })
  list = [...pending.values()].sort((a, b) => b.createdAt - a.createdAt)
  for (const l of listeners) l()
}

/** Every session opened in this tab that may have no transcript yet, newest first; re-renders when one is added. */
export function usePendingSessions() {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    () => list,
  )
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

/** A pending session as a list row, until the real row (same id) takes its place. */
export function pendingRow(p: PendingSession): SessionRow {
  return {
    sessionId: p.sessionId,
    provider: p.provider,
    summary: p.prompt.slice(0, 80) || 'New session',
    cwd: p.cwd,
    lastModified: p.createdAt,
    createdAt: p.createdAt,
    razh: true,
  }
}
