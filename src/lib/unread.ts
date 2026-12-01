import { useSyncExternalStore } from 'react'

/**
 * Read state for the session list, kept in this browser. `base` is when the
 * app first tracked reads: everything older counts as read, so a fresh install
 * starts with nothing unread. `seen[id]` is the session's last activity the
 * user has seen; 0 marks it unread by hand.
 */
export type Seen = { base: number; seen: Record<string, number> }

const KEY = 'razh:seen-sessions'

/** A session is unread when it has activity newer than what the user last saw. */
export const isUnread = (state: Seen, id: string, lastModified: number) => lastModified > (state.seen[id] ?? state.base)

function load(): Seen {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Seen | null
    if (v && typeof v.base === 'number' && v.seen && typeof v.seen === 'object') return v
  } catch {
    // Unreadable state starts over as all read.
  }
  const fresh = { base: Date.now(), seen: {} }
  localStorage.setItem(KEY, JSON.stringify(fresh))
  return fresh
}

let state: Seen | undefined
const listeners = new Set<() => void>()

function set(next: Seen) {
  state = next
  // ponytail: one entry per session ever opened, never pruned; drop ids missing from the list if this grows large.
  localStorage.setItem(KEY, JSON.stringify(next))
  listeners.forEach((l) => l())
}

const get = () => (state ??= load())

export function markRead(id: string, lastModified: number) {
  const s = get()
  if ((s.seen[id] ?? s.base) >= lastModified && s.seen[id] !== 0) return
  set({ ...s, seen: { ...s.seen, [id]: lastModified } })
}

export function markUnread(id: string) {
  const s = get()
  set({ ...s, seen: { ...s.seen, [id]: 0 } })
}

export function useSeen() {
  return useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), get)
}
