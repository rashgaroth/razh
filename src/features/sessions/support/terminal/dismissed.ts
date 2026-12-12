import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'

type DismissedState = {
  /** Ended background shells whose tab was closed, by task id; they stay closed. */
  ids: Record<string, true>
  add: (id: string) => void
}

// ponytail: ids are never pruned; drop old ones if this grows past a few hundred.
export const useDismissed = create<DismissedState>()(
  persist(
    (set) => ({
      ids: {},
      add: (id) => set((s) => ({ ids: { ...s.ids, [id]: true } })),
    }),
    { name: 'razh:dismissed-shells', version: 1, storage: createJSONStorage(() => localStorage) },
  ),
)
