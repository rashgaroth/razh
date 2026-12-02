import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'

type TrashedState = {
  /** Output paths moved to the Trash from the Output box; their rows stay hidden. */
  paths: Record<string, true>
  add: (path: string) => void
}

// ponytail: a path stays hidden even if a later run writes a new file there; key by mtime if that turns up.
export const useTrashed = create<TrashedState>()(
  persist(
    (set) => ({
      paths: {},
      add: (path) => set((s) => ({ paths: { ...s.paths, [path]: true } })),
    }),
    { name: 'razh:trashed-outputs', version: 1, storage: createJSONStorage(() => localStorage) },
  ),
)
