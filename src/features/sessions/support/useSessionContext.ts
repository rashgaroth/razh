import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import type { SessionRow } from '@/lib/types'

/** An artifact the session published. */
export type Artifact = { url: string; title: string }

/** A background command the agent started (a server, a watcher), with the end of its output. */
export type Shell = {
  taskId: string
  toolUseId: string
  command: string
  description?: string
  startedAt?: number
  status: 'running' | 'completed' | 'failed' | 'stopped'
  summary?: string
  outputTail?: string
}

/** A foreground command's output while it runs, oldest first; paired with the Bash call still waiting for its result. */
export type Foreground = { taskId: string; startedAt: number; outputTail: string }

export type ContextWindow = { used: number; size: number; model?: string; compacted?: boolean }
export type SessionContext = { shells: Shell[]; foreground: Foreground[]; artifacts: Artifact[]; window?: ContextWindow }

/**
 * What the server reads from the whole transcript: background shells,
 * running foreground output, published artifacts and how full the context
 * window is. One query, shared by the context panel and the chat header.
 * `fast` polls every second, for a command whose output is being watched.
 */
export function useSessionContext(session: SessionRow | undefined, live: boolean, fast = false) {
  return useQuery({
    queryKey: ['context', session?.sessionId],
    queryFn: () => api<SessionContext>(`/api/sessions/${session!.sessionId}/context?provider=${session!.provider}`),
    enabled: !!session,
    // Fast while a command runs, slow while the session could change, idle otherwise.
    refetchInterval: (q) => (fast ? 1000 : q.state.data?.shells.some((s) => s.status === 'running') ? 2000 : live ? 6000 : false),
  })
}
