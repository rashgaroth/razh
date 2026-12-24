import { create } from 'zustand'

type ClosedAgents = {
  /** Finished agents whose tab was closed, by agent id; ids are unique across sessions. */
  ids: Record<string, true>
  close: (id: string) => void
}

/** Agent tabs closed in this window. Not persisted: a turn's agents leave with the next prompt anyway. */
export const useClosedAgents = create<ClosedAgents>()((set) => ({
  ids: {},
  close: (id) => set((s) => ({ ids: { ...s.ids, [id]: true } })),
}))
