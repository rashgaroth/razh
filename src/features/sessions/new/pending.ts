import { useSyncExternalStore } from 'react'
import type { Attached, NewSessionOptions } from '../useLiveSession'
import type { Provider, SessionRow } from '@/lib/types'

export type PendingSession = NewSessionOptions & {
  sessionId: string
  provider: Provider
  prompt: string
  createdAt: number
  /** Images and PDFs sent with the first prompt. */
  attachments?: Attached[]
  /** The first prompt was typed with `/plan`: it plans, and `permissionMode` is the mode the plan returns to. */
  plan?: boolean
}

/**
 * Sessions created in this tab that have no transcript on disk yet. The chat
 * view sends the first prompt itself (so it sees every streamed event), and
 * shows the pending entry until the session list picks the real one up.
 *
 * Kept in sessionStorage too: a reload (or a dev hot update of this module)
 * would otherwise forget a session opened without a first message, and its
 * chat would fall back to the empty "pick a session" view with no composer.
 * `sent` is stored as well, so a reload never sends a first prompt twice.
 */
type Entry = PendingSession & { sent: boolean }
const STORE = 'razh:pending'

function load() {
  try {
    return new Map<string, Entry>(JSON.parse(sessionStorage.getItem(STORE) ?? '[]'))
  } catch {
    return new Map<string, Entry>()
  }
}

// Attachments stay in memory only: their base64 would overflow storage, and their preview URLs die with the page.
function save() {
  try {
    sessionStorage.setItem(STORE, JSON.stringify([...pending].map(([id, p]) => [id, { ...p, attachments: undefined }])))
  } catch {
    // Storage full or unavailable: the in-memory map still serves this page.
  }
}

const pending = load()
const sorted = () => [...pending.values()].sort((a, b) => b.createdAt - a.createdAt)

/** Newest first, rebuilt only when a session is added, so it is a stable snapshot for React. */
let list: PendingSession[] = sorted()
const listeners = new Set<() => void>()

function changed() {
  save()
  list = sorted()
  for (const l of listeners) l()
}

export function addPending(p: PendingSession) {
  pending.set(p.sessionId, { ...p, sent: false })
  changed()
}

/** Forgets deleted sessions, so the list does not bring them back as rows with no transcript. */
export function removePending(sessionIds: string[]) {
  if (sessionIds.map((id) => pending.delete(id)).includes(true)) changed()
}

/** Every session opened in this tab that may have no transcript yet, newest first; re-renders when one is added or removed. */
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
  save()
  return p
}

/**
 * The options a Claude session opened in this tab was created with, for every
 * message sent to it. Not used up by the first one: a first message that never
 * reached the transcript (a lost socket, a failed run) would leave the next one
 * with nothing to start from. The server resumes once the transcript exists.
 */
export function startOptions(sessionId: string): NewSessionOptions | undefined {
  const p = pending.get(sessionId)
  return p?.provider === 'claude' ? { cwd: p.cwd, model: p.model, effort: p.effort, permissionMode: p.permissionMode } : undefined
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
