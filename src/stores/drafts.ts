import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type { Attached } from '../lib/ws'

type Update<T> = T | ((prev: T) => T)

type DraftState = {
  /** Unsent composer text per session; persisted, so a draft survives switching sessions and reloads. */
  text: Record<string, string>
  /** Unsent attachments per session; kept in memory only, since base64 files would overflow localStorage. */
  attachments: Record<string, Attached[]>
  setText: (sessionId: string, text: string) => void
  setAttachments: (sessionId: string, update: Update<Attached[]>) => void
}

/** A stable empty list, so selectors on a session with no attachments do not re-render. */
export const NO_ATTACHMENTS: Attached[] = []

const without = <T,>(map: Record<string, T>, key: string) => {
  const { [key]: _, ...rest } = map
  return rest
}

// ponytail: one localStorage write per keystroke for the whole map; debounce if drafts get large or many.
export const useDrafts = create<DraftState>()(
  persist(
    (set) => ({
      text: {},
      attachments: {},
      // An emptied draft is dropped, so the map only holds sessions with something unsent.
      setText: (sessionId, text) => set((s) => ({ text: text ? { ...s.text, [sessionId]: text } : without(s.text, sessionId) })),
      setAttachments: (sessionId, update) =>
        set((s) => {
          const next = typeof update === 'function' ? update(s.attachments[sessionId] ?? NO_ATTACHMENTS) : update
          return { attachments: next.length ? { ...s.attachments, [sessionId]: next } : without(s.attachments, sessionId) }
        }),
    }),
    {
      name: 'razh:drafts',
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ text: s.text }),
    },
  ),
)
